import Foundation
import Capacitor
import AVFoundation
import CoreImage
import ImageIO
import Metal
import MetalKit
import Photos
import UIKit
import UniformTypeIdentifiers

/// Kinora's RAW camera with a live film look (Shoot v2).
///
/// - Live view: AVCaptureVideoDataOutput frames -> Core Image colour cube (the look,
///   baked by the web app) -> an MTKView behind the transparent web view. Colour
///   management is off on this path: the cube maps the camera's own code values
///   (Apple Log on iPhones that record it, Rec.709 video otherwise) straight to the
///   sRGB values the screen shows. Late frames are dropped, never queued.
/// - Capture: Apple ProRAW, Bayer RAW, or HEIF via AVCapturePhotoOutput. RAW is
///   developed with CIRAWFilter with Apple's tone curve, sharpening and local tone
///   mapping off, one stop darker (the Lab restores it). A graded copy, rendered
///   through the "still" cube, goes to Photos; the RAW stays re-editable in Develop.
/// - Video: the graded frames are written with AVAssetWriter (picture only) and
///   saved to Photos.
@objc(KinoraCameraPlugin)
public class KinoraCameraPlugin: CAPPlugin, CAPBridgedPlugin, AVCapturePhotoCaptureDelegate,
                                 AVCaptureVideoDataOutputSampleBufferDelegate, MTKViewDelegate {
    public let identifier = "KinoraCameraPlugin"
    public let jsName = "KinoraCamera"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "start", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "capture", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setControls", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "saveToPhotos", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setLiveLut", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setStillLut", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setLiveLookEnabled", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "startRecording", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stopRecording", returnType: CAPPluginReturnPromise),
    ]

    /// Exposure the developed image is pulled down by, restored by the Lab (2 = one stop).
    private static let headroomGain: Double = 2
    /// Long edge of the developed image handed to the Lab (the DNG keeps full resolution).
    private static let developedLongEdge: CGFloat = 4032

    private let session = AVCaptureSession()
    private let photoOutput = AVCapturePhotoOutput()
    private let videoOutput = AVCaptureVideoDataOutput()
    private var device: AVCaptureDevice?
    private var input: AVCaptureDeviceInput?
    private var position: AVCaptureDevice.Position = .back
    private let sessionQueue = DispatchQueue(label: "app.kinora.camera.session")
    /// Frames, the live cube and recording all live on this queue.
    private let videoQueue = DispatchQueue(label: "app.kinora.camera.video", qos: .userInitiated)
    private let lock = NSLock()
    private var pending: [Int64: (call: CAPPluginCall, format: String, graded: Bool)] = [:]
    private let ciContext = CIContext(options: [.workingColorSpace: CGColorSpace(name: CGColorSpace.extendedLinearSRGB)!])

    // Live look state (videoQueue)
    private var liveCube: CIFilter?
    private var liveEnabled = true
    private var liveInputSpace = "rec709"
    // Still cubes by kind ("raw" / "heif"), guarded by `lock`
    private var stillCubes: [String: (size: Int, data: Data)] = [:]

    // Live view
    private var mtkView: MTKView?
    private var metalQueue: MTLCommandQueue?
    /// Unmanaged Core Image context on the GPU: code values in, code values out.
    private var liveContext: CIContext?
    private var latestFrame: CIImage?          // guarded by `lock`

    // Recording (videoQueue)
    private var writer: AVAssetWriter?
    private var writerInput: AVAssetWriterInput?
    private var writerAdaptor: AVAssetWriterInputPixelBufferAdaptor?
    private var writerStart: CMTime?
    private var writerLast: CMTime?
    private var writerURL: URL?
    private var writerSize: CGSize = .zero
    private var recordingRequested = false

    // MARK: - Session

    @objc func start(_ call: CAPPluginCall) {
        let lens = call.getString("lens") ?? "wide"
        let pos: AVCaptureDevice.Position = call.getString("position") == "front" ? .front : .back
        let wantLog = call.getBool("appleLog") ?? true
        AVCaptureDevice.requestAccess(for: .video) { granted in
            guard granted else {
                call.reject("Camera access is off. Turn it on in Settings › Kinora › Camera.")
                return
            }
            self.sessionQueue.async {
                do {
                    try self.configure(lens: lens, position: pos, appleLog: wantLog)
                    if !self.session.isRunning { self.session.startRunning() }
                    DispatchQueue.main.async {
                        self.showPreview()
                        call.resolve(self.capabilities())
                    }
                } catch {
                    call.reject(error.localizedDescription)
                }
            }
        }
    }

    @objc func stop(_ call: CAPPluginCall) {
        sessionQueue.async {
            if self.session.isRunning { self.session.stopRunning() }
            DispatchQueue.main.async {
                self.hidePreview()
                call.resolve()
            }
        }
    }

    private func configure(lens: String, position: AVCaptureDevice.Position, appleLog: Bool) throws {
        let type: AVCaptureDevice.DeviceType
        switch (position, lens) {
        case (.back, "ultraWide"): type = .builtInUltraWideCamera
        case (.back, "tele"): type = .builtInTelephotoCamera
        default: type = .builtInWideAngleCamera
        }
        guard let dev = AVCaptureDevice.default(type, for: .video, position: position)
                ?? AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: position) else {
            throw NSError(domain: "KinoraCamera", code: 1, userInfo: [NSLocalizedDescriptionKey: "No camera found on this device."])
        }
        self.position = position
        session.beginConfiguration()
        defer { session.commitConfiguration() }
        session.sessionPreset = .photo
        session.automaticallyConfiguresCaptureDeviceForWideColor = true
        if let old = input { session.removeInput(old) }
        let newInput = try AVCaptureDeviceInput(device: dev)
        guard session.canAddInput(newInput) else {
            throw NSError(domain: "KinoraCamera", code: 2, userInfo: [NSLocalizedDescriptionKey: "This camera can't be used right now."])
        }
        session.addInput(newInput)
        input = newInput
        device = dev
        if !session.outputs.contains(photoOutput) {
            guard session.canAddOutput(photoOutput) else {
                throw NSError(domain: "KinoraCamera", code: 3, userInfo: [NSLocalizedDescriptionKey: "Photo capture isn't available."])
            }
            session.addOutput(photoOutput)
        }
        if !session.outputs.contains(videoOutput), session.canAddOutput(videoOutput) {
            videoOutput.videoSettings = [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA]
            videoOutput.alwaysDiscardsLateVideoFrames = true
            videoOutput.setSampleBufferDelegate(self, queue: videoQueue)
            session.addOutput(videoOutput)
        }
        photoOutput.maxPhotoQualityPrioritization = .quality
        // ProRAW must be switched on after the output joins the session
        photoOutput.isAppleProRAWEnabled = photoOutput.isAppleProRAWSupported
        let proRawWithoutLog = photoOutput.isAppleProRAWSupported

        var liveSpace = "rec709"
        if appleLog, #available(iOS 17.0, *), let fmt = appleLogFormat(dev) {
            // Apple Log needs a hand-picked format and the colour space set by us
            session.sessionPreset = .inputPriority
            session.automaticallyConfiguresCaptureDeviceForWideColor = false
            try dev.lockForConfiguration()
            dev.activeFormat = fmt
            dev.activeColorSpace = .appleLog
            dev.unlockForConfiguration()
            photoOutput.isAppleProRAWEnabled = photoOutput.isAppleProRAWSupported
            if proRawWithoutLog && !photoOutput.isAppleProRAWSupported {
                // Keep ProRAW: it matters more for stills than a log viewfinder
                session.sessionPreset = .photo
                session.automaticallyConfiguresCaptureDeviceForWideColor = true
                photoOutput.isAppleProRAWEnabled = photoOutput.isAppleProRAWSupported
            } else {
                liveSpace = "apple-log"
            }
        }
        if #available(iOS 16.0, *), let maxDim = dev.activeFormat.supportedMaxPhotoDimensions.last {
            photoOutput.maxPhotoDimensions = maxDim
        }
        if let conn = videoOutput.connection(with: .video) {
            if #available(iOS 17.0, *) {
                if conn.isVideoRotationAngleSupported(90) { conn.videoRotationAngle = 90 }
            } else if conn.isVideoOrientationSupported {
                conn.videoOrientation = .portrait
            }
            if conn.isVideoMirroringSupported {
                conn.automaticallyAdjustsVideoMirroring = false
                conn.isVideoMirrored = position == .front
            }
        }
        videoQueue.async { self.liveInputSpace = liveSpace }
        liveInputSpaceForCaps = liveSpace
    }

    /// The best Apple Log format at or under 4K (log needs a hand-picked format).
    @available(iOS 17.0, *)
    private func appleLogFormat(_ dev: AVCaptureDevice) -> AVCaptureDevice.Format? {
        let log = dev.formats.filter { $0.supportedColorSpaces.contains(.appleLog) }
        func dims(_ f: AVCaptureDevice.Format) -> Int32 {
            let d = CMVideoFormatDescriptionGetDimensions(f.formatDescription)
            return d.width <= 3840 ? d.width * d.height : 0
        }
        return log.max { dims($0) < dims($1) }
    }

    private var liveInputSpaceForCaps = "rec709"

    private func capabilities() -> [String: Any] {
        let discovery = AVCaptureDevice.DiscoverySession(
            deviceTypes: [.builtInUltraWideCamera, .builtInWideAngleCamera, .builtInTelephotoCamera],
            mediaType: .video, position: .back)
        var lenses: [String] = []
        for d in discovery.devices {
            switch d.deviceType {
            case .builtInUltraWideCamera: lenses.append("ultraWide")
            case .builtInWideAngleCamera: lenses.append("wide")
            case .builtInTelephotoCamera: lenses.append("tele")
            default: break
            }
        }
        let order = ["ultraWide", "wide", "tele"]
        lenses = order.filter { lenses.contains($0) }
        let raws = photoOutput.availableRawPhotoPixelFormatTypes
        let format = device?.activeFormat
        return [
            "lenses": lenses.isEmpty ? ["wide"] : lenses,
            "front": AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .front) != nil,
            "proRaw": raws.contains { AVCapturePhotoOutput.isAppleProRAWPixelFormat($0) },
            "bayerRaw": raws.contains { AVCapturePhotoOutput.isBayerRAWPixelFormat($0) },
            "heif": photoOutput.availablePhotoCodecTypes.contains(.hevc),
            "iso": ["min": format?.minISO ?? 0, "max": format?.maxISO ?? 0],
            "shutter": [
                "min": format.map { CMTimeGetSeconds($0.minExposureDuration) } ?? 0,
                "max": format.map { CMTimeGetSeconds($0.maxExposureDuration) } ?? 0,
            ],
            "exposureBias": ["min": device?.minExposureTargetBias ?? -2, "max": device?.maxExposureTargetBias ?? 2],
            "manualFocus": device?.isLockingFocusWithCustomLensPositionSupported ?? false,
            "liveInputSpace": liveInputSpaceForCaps,
            "video": true,
        ]
    }

    // MARK: - Live look

    /// Decode a base64 RGBA float32 cube (red fastest) into a CIColorCube filter.
    private func makeCube(_ call: CAPPluginCall) -> (size: Int, data: Data)? {
        guard let size = call.getInt("size"), size >= 2, size <= 64,
              let b64 = call.getString("data"), let data = Data(base64Encoded: b64),
              data.count == size * size * size * 4 * MemoryLayout<Float32>.size else { return nil }
        return (size, data)
    }

    private static func cubeFilter(size: Int, data: Data) -> CIFilter? {
        // Plain CIColorCube: with colour management off, it maps code values directly
        return CIFilter(name: "CIColorCube", parameters: ["inputCubeDimension": size, "inputCubeData": data])
    }

    @objc func setLiveLut(_ call: CAPPluginCall) {
        guard let cube = makeCube(call) else { call.reject("That look couldn't be loaded into the camera."); return }
        videoQueue.async {
            self.liveCube = Self.cubeFilter(size: cube.size, data: cube.data)
            call.resolve()
        }
    }

    @objc func setStillLut(_ call: CAPPluginCall) {
        guard let cube = makeCube(call) else { call.reject("That look couldn't be loaded into the camera."); return }
        let kind = call.getString("kind") == "heif" ? "heif" : "raw"
        lock.lock(); stillCubes[kind] = cube; lock.unlock()
        call.resolve()
    }

    @objc func setLiveLookEnabled(_ call: CAPPluginCall) {
        let on = call.getBool("enabled") ?? true
        videoQueue.async { self.liveEnabled = on; call.resolve() }
    }

    public func captureOutput(_ output: AVCaptureOutput, didOutput sampleBuffer: CMSampleBuffer, from connection: AVCaptureConnection) {
        guard let pixels = CMSampleBufferGetImageBuffer(sampleBuffer) else { return }
        // Code values exactly as the camera wrote them (no colour management)
        var image = CIImage(cvPixelBuffer: pixels, options: [.colorSpace: NSNull()])
        if liveEnabled, let cube = liveCube {
            cube.setValue(image, forKey: kCIInputImageKey)
            if let graded = cube.outputImage { image = graded }
        }
        lock.lock(); latestFrame = image; lock.unlock()
        if recordingRequested || writer != nil {
            appendToRecording(image, time: CMSampleBufferGetPresentationTimeStamp(sampleBuffer))
        }
    }

    // MARK: - Live view behind the web view

    private func showPreview() {
        guard let vc = bridge?.viewController, let webView = bridge?.webView else { return }
        if mtkView == nil, let mtl = MTLCreateSystemDefaultDevice() {
            let view = MTKView(frame: vc.view.bounds, device: mtl)
            view.framebufferOnly = false          // Core Image writes into the drawable
            view.colorPixelFormat = .bgra8Unorm
            view.preferredFramesPerSecond = 30
            view.autoResizeDrawable = true
            view.isOpaque = true
            view.backgroundColor = .black
            view.clearColor = MTLClearColor(red: 0, green: 0, blue: 0, alpha: 1)
            view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
            view.delegate = self
            view.accessibilityIdentifier = "kinoraPreview"
            metalQueue = mtl.makeCommandQueue()
            if let q = metalQueue {
                liveContext = CIContext(mtlCommandQueue: q, options: [.workingColorSpace: NSNull(), .cacheIntermediates: false])
            }
            mtkView = view
        }
        guard let view = mtkView else { return }
        view.frame = vc.view.bounds
        view.isPaused = false
        if view.superview == nil { vc.view.insertSubview(view, at: 0) }
        vc.view.backgroundColor = .black
        webView.isOpaque = false
        webView.backgroundColor = .clear
        webView.scrollView.backgroundColor = .clear
    }

    private func hidePreview() {
        mtkView?.isPaused = true
        mtkView?.removeFromSuperview()
        lock.lock(); latestFrame = nil; lock.unlock()
        guard let webView = bridge?.webView else { return }
        webView.isOpaque = true
        webView.backgroundColor = UIColor(red: 0.06, green: 0.06, blue: 0.063, alpha: 1)
    }

    public func mtkView(_ view: MTKView, drawableSizeWillChange size: CGSize) {}

    public func draw(in view: MTKView) {
        lock.lock(); let frame = latestFrame; lock.unlock()
        guard let image = frame, let context = liveContext, let queue = metalQueue,
              let drawable = view.currentDrawable, let buffer = queue.makeCommandBuffer() else { return }
        let target = view.drawableSize
        let src = image.extent
        guard src.width > 0, src.height > 0, target.width > 0, target.height > 0 else { return }
        // Fit (like resizeAspect), centred
        let scale = min(target.width / src.width, target.height / src.height)
        let w = src.width * scale, h = src.height * scale
        let fitted = image
            .transformed(by: CGAffineTransform(translationX: -src.minX, y: -src.minY))
            .transformed(by: CGAffineTransform(scaleX: scale, y: scale))
            .transformed(by: CGAffineTransform(translationX: (target.width - w) / 2, y: (target.height - h) / 2))
        let background = CIImage(color: .black).cropped(to: CGRect(origin: .zero, size: target))
        let dest = CIRenderDestination(width: Int(target.width), height: Int(target.height),
                                       pixelFormat: view.colorPixelFormat, commandBuffer: buffer,
                                       mtlTextureProvider: { drawable.texture })
        dest.colorSpace = nil   // code values go to the screen untouched
        do {
            _ = try context.startTask(toRender: fitted.composited(over: background), to: dest)
        } catch { return }
        buffer.present(drawable)
        buffer.commit()
    }

    // MARK: - Video with the look baked in

    @objc func startRecording(_ call: CAPPluginCall) {
        PHPhotoLibrary.requestAuthorization(for: .addOnly) { status in
            guard status == .authorized || status == .limited else {
                call.reject("Kinora can't add to Photos. Allow it in Settings › Kinora › Photos.")
                return
            }
            self.videoQueue.async {
                guard self.writer == nil, !self.recordingRequested else { call.reject("Already recording."); return }
                self.recordingRequested = true   // the writer is created on the next frame (its size)
                call.resolve()
            }
        }
    }

    private func appendToRecording(_ image: CIImage, time: CMTime) {
        if writer == nil {
            guard recordingRequested else { return }
            recordingRequested = false
            do { try beginWriter(size: image.extent.size) } catch { return }
        }
        guard let w = writer, w.status == .writing || w.status == .unknown,
              let input = writerInput, let adaptor = writerAdaptor, let context = liveContext else { return }
        if w.status == .unknown {
            w.startWriting()
            w.startSession(atSourceTime: time)
            writerStart = time
        }
        guard input.isReadyForMoreMediaData, let pool = adaptor.pixelBufferPool else { return } // drop rather than block
        var out: CVPixelBuffer?
        CVPixelBufferPoolCreatePixelBuffer(nil, pool, &out)
        guard let buffer = out else { return }
        let placed = image.transformed(by: CGAffineTransform(translationX: -image.extent.minX, y: -image.extent.minY))
        context.render(placed, to: buffer, bounds: CGRect(origin: .zero, size: writerSize), colorSpace: nil)
        if adaptor.append(buffer, withPresentationTime: time) { writerLast = time }
    }

    private func beginWriter(size: CGSize) throws {
        let dir = try shotsFolder()
        let url = dir.appendingPathComponent("KIN_\(Int(Date().timeIntervalSince1970 * 1000)).mov")
        let w = try AVAssetWriter(outputURL: url, fileType: .mov)
        let even = CGSize(width: floor(size.width / 2) * 2, height: floor(size.height / 2) * 2)
        let pixels = Int(even.width * even.height)
        var settings: [String: Any] = [
            AVVideoCodecKey: AVVideoCodecType.hevc,
            AVVideoWidthKey: Int(even.width),
            AVVideoHeightKey: Int(even.height),
            AVVideoCompressionPropertiesKey: [AVVideoAverageBitRateKey: max(8_000_000, pixels * 6)],
            AVVideoColorPropertiesKey: [
                AVVideoColorPrimariesKey: AVVideoColorPrimaries_ITU_R_709_2,
                AVVideoTransferFunctionKey: AVVideoTransferFunction_ITU_R_709_2,
                AVVideoYCbCrMatrixKey: AVVideoYCbCrMatrix_ITU_R_709_2,
            ],
        ]
        // HEVC where the writer can encode it, H.264 otherwise
        if !w.canApply(outputSettings: settings, forMediaType: .video) { settings[AVVideoCodecKey] = AVVideoCodecType.h264 }
        let input = AVAssetWriterInput(mediaType: .video, outputSettings: settings)
        input.expectsMediaDataInRealTime = true
        let adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: input, sourcePixelBufferAttributes: [
            kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
            kCVPixelBufferWidthKey as String: Int(even.width),
            kCVPixelBufferHeightKey as String: Int(even.height),
            kCVPixelBufferMetalCompatibilityKey as String: true,
        ])
        guard w.canAdd(input) else { throw NSError(domain: "KinoraCamera", code: 20, userInfo: [NSLocalizedDescriptionKey: "Video can't be recorded on this device."]) }
        w.add(input)
        writer = w; writerInput = input; writerAdaptor = adaptor; writerURL = url; writerSize = even
        writerStart = nil; writerLast = nil
    }

    @objc func stopRecording(_ call: CAPPluginCall) {
        videoQueue.async {
            self.recordingRequested = false
            guard let w = self.writer, let input = self.writerInput, let url = self.writerURL, w.status == .writing else {
                self.resetWriter()
                call.reject("Nothing was recorded.")
                return
            }
            let duration = (self.writerLast ?? .zero) - (self.writerStart ?? .zero)
            let size = self.writerSize
            input.markAsFinished()
            w.finishWriting {
                self.videoQueue.async { self.resetWriter() }
                guard w.status == .completed else { call.reject(w.error?.localizedDescription ?? "The video couldn't be saved."); return }
                PHPhotoLibrary.shared().performChanges({
                    let request = PHAssetCreationRequest.forAsset()
                    request.addResource(with: .video, fileURL: url, options: nil)
                }) { ok, error in
                    if ok {
                        call.resolve(["path": url.absoluteString, "duration": CMTimeGetSeconds(duration),
                                      "width": Int(size.width), "height": Int(size.height)])
                    } else {
                        call.reject(error?.localizedDescription ?? "Saving the video to Photos failed.")
                    }
                }
            }
        }
    }

    private func resetWriter() {
        writer = nil; writerInput = nil; writerAdaptor = nil; writerURL = nil; writerStart = nil; writerLast = nil
    }

    // MARK: - Capture

    @objc func capture(_ call: CAPPluginCall) {
        let format = call.getString("format") ?? "proraw"
        let graded = call.getBool("saveGraded") ?? false
        sessionQueue.async {
            guard self.session.isRunning else {
                call.reject("The camera isn't running.")
                return
            }
            let raws = self.photoOutput.availableRawPhotoPixelFormatTypes
            var rawType: OSType?
            if format == "proraw" { rawType = raws.first { AVCapturePhotoOutput.isAppleProRAWPixelFormat($0) } }
            if format == "bayer" { rawType = raws.first { AVCapturePhotoOutput.isBayerRAWPixelFormat($0) } }
            let settings: AVCapturePhotoSettings
            if let t = rawType {
                settings = AVCapturePhotoSettings(rawPixelFormatType: t)
            } else if self.photoOutput.availablePhotoCodecTypes.contains(.hevc) {
                settings = AVCapturePhotoSettings(format: [AVVideoCodecKey: AVVideoCodecType.hevc])
            } else {
                settings = AVCapturePhotoSettings()
            }
            if #available(iOS 16.0, *) { settings.maxPhotoDimensions = self.photoOutput.maxPhotoDimensions }
            let used = rawType == nil ? "heif" : format
            self.lock.lock(); self.pending[settings.uniqueID] = (call, used, graded); self.lock.unlock()
            self.photoOutput.capturePhoto(with: settings, delegate: self)
        }
    }

    private func take(_ id: Int64) -> (call: CAPPluginCall, format: String, graded: Bool)? {
        lock.lock(); defer { lock.unlock() }
        return pending.removeValue(forKey: id)
    }

    public func photoOutput(_ output: AVCapturePhotoOutput, didFinishProcessingPhoto photo: AVCapturePhoto, error: Error?) {
        guard let job = take(photo.resolvedSettings.uniqueID) else { return }
        if let error = error { job.call.reject(error.localizedDescription); return }
        guard let data = photo.fileDataRepresentation() else { job.call.reject("The photo came back empty."); return }
        DispatchQueue.global(qos: .userInitiated).async {
            do {
                var result = try self.store(data: data, isRaw: photo.isRawPhoto, format: job.format)
                // CGImage is a Core Foundation type: check its type ID rather than casting with as?
                if job.graded, let any = result["developedImage"], CFGetTypeID(any as CFTypeRef) == CGImage.typeID {
                    result["gradedSaved"] = self.saveGraded(any as! CGImage, kind: photo.isRawPhoto ? "raw" : "heif")
                }
                result.removeValue(forKey: "developedImage")
                job.call.resolve(result)
            } catch {
                job.call.reject(error.localizedDescription)
            }
        }
    }

    public func photoOutput(_ output: AVCapturePhotoOutput, didFinishCaptureFor resolvedSettings: AVCaptureResolvedPhotoSettings, error: Error?) {
        // Only reached with a job still pending when no photo was delivered
        if let error = error, let job = take(resolvedSettings.uniqueID) { job.call.reject(error.localizedDescription) }
    }

    private func shotsFolder() throws -> URL {
        let docs = try FileManager.default.url(for: .documentDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
        let dir = docs.appendingPathComponent("Kinora", isDirectory: true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir
    }

    /// Writes the original and the developed copy; returns the developed sRGB image too
    /// (key "developedImage") so a graded copy can be made from the exact same pixels.
    private func store(data: Data, isRaw: Bool, format: String) throws -> [String: Any] {
        let dir = try shotsFolder()
        let stamp = Int(Date().timeIntervalSince1970 * 1000)
        let original = dir.appendingPathComponent("KIN_\(stamp).\(isRaw ? "dng" : "heic")")
        try data.write(to: original)
        let developed = dir.appendingPathComponent("KIN_\(stamp)_dev.\(isRaw ? "png" : "jpg")")
        let srgb = CGColorSpace(name: CGColorSpace.sRGB)!

        let image: CIImage
        if isRaw {
            guard let raw = CIRAWFilter(imageData: data, identifierHint: nil) else {
                throw NSError(domain: "KinoraCamera", code: 10, userInfo: [NSLocalizedDescriptionKey: "This RAW photo couldn't be developed."])
            }
            // Untouched scene light: no tone curve, no sharpening, no local tone mapping
            raw.boostAmount = 0
            if raw.isSharpnessSupported { raw.sharpnessAmount = 0 }
            if raw.isLocalToneMapSupported { raw.localToneMapAmount = 0 }
            if raw.isLuminanceNoiseReductionSupported { raw.luminanceNoiseReductionAmount = 0.15 }
            if raw.isColorNoiseReductionSupported { raw.colorNoiseReductionAmount = 0.5 }
            raw.exposure = Float(-log2(Self.headroomGain))
            let longEdge = max(raw.nativeSize.width, raw.nativeSize.height)
            if longEdge > Self.developedLongEdge { raw.scaleFactor = Float(Self.developedLongEdge / longEdge) }
            guard let out = raw.outputImage else {
                throw NSError(domain: "KinoraCamera", code: 11, userInfo: [NSLocalizedDescriptionKey: "This RAW photo couldn't be developed."])
            }
            image = out
        } else {
            guard let heif = CIImage(data: data, options: [.applyOrientationProperty: true]) else {
                throw NSError(domain: "KinoraCamera", code: 13, userInfo: [NSLocalizedDescriptionKey: "The photo couldn't be saved."])
            }
            image = heif
        }
        // One sRGB 8-bit rendering feeds both the Develop copy and the graded copy
        guard let cg = ciContext.createCGImage(image, from: image.extent, format: .RGBA8, colorSpace: srgb) else {
            throw NSError(domain: "KinoraCamera", code: 12, userInfo: [NSLocalizedDescriptionKey: "The developed photo couldn't be saved."])
        }
        try writeImage(cg, to: developed, type: isRaw ? UTType.png : UTType.jpeg, quality: 0.95)
        return [
            "developedPath": developed.absoluteString,
            "originalPath": original.absoluteString,
            "format": format,
            "width": cg.width,
            "height": cg.height,
            "gain": isRaw ? Self.headroomGain : 1,
            "raw": isRaw,
            "developedImage": cg,
        ]
    }

    private func writeImage(_ image: CGImage, to url: URL, type: UTType, quality: Double) throws {
        guard let dest = CGImageDestinationCreateWithURL(url as CFURL, type.identifier as CFString, 1, nil) else {
            throw NSError(domain: "KinoraCamera", code: 14, userInfo: [NSLocalizedDescriptionKey: "The photo couldn't be written."])
        }
        CGImageDestinationAddImage(dest, image, [kCGImageDestinationLossyCompressionQuality: quality] as CFDictionary)
        guard CGImageDestinationFinalize(dest) else {
            throw NSError(domain: "KinoraCamera", code: 15, userInfo: [NSLocalizedDescriptionKey: "The photo couldn't be written."])
        }
    }

    /// The developed sRGB pixels through the still cube, saved to Photos as a JPEG.
    private func saveGraded(_ developed: CGImage, kind: String) -> Bool {
        lock.lock(); let cube = stillCubes[kind]; lock.unlock()
        guard let c = cube, let filter = Self.cubeFilter(size: c.size, data: c.data) else { return false }
        let unmanaged = CIContext(options: [.workingColorSpace: NSNull()])
        filter.setValue(CIImage(cgImage: developed, options: [.colorSpace: NSNull()]), forKey: kCIInputImageKey)
        guard let out = filter.outputImage,
              let graded = unmanaged.createCGImage(out, from: out.extent, format: .RGBA8, colorSpace: CGColorSpace(name: CGColorSpace.sRGB)!) else { return false }
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("KIN_graded_\(UUID().uuidString).jpg")
        do { try writeImage(graded, to: url, type: .jpeg, quality: 0.95) } catch { return false }
        let done = DispatchSemaphore(value: 0)
        var saved = false
        PHPhotoLibrary.requestAuthorization(for: .addOnly) { status in
            guard status == .authorized || status == .limited else { done.signal(); return }
            PHPhotoLibrary.shared().performChanges({
                PHAssetCreationRequest.forAsset().addResource(with: .photo, fileURL: url, options: nil)
            }) { ok, _ in saved = ok; done.signal() }
        }
        done.wait()
        try? FileManager.default.removeItem(at: url)
        return saved
    }

    // MARK: - Manual controls

    @objc func setControls(_ call: CAPPluginCall) {
        sessionQueue.async {
            guard let dev = self.device else { call.reject("The camera isn't running."); return }
            do {
                try dev.lockForConfiguration()
                defer { dev.unlockForConfiguration() }
                let fmt = dev.activeFormat
                if let bias = call.getFloat("exposureBias") {
                    dev.setExposureTargetBias(min(max(bias, dev.minExposureTargetBias), dev.maxExposureTargetBias), completionHandler: nil)
                }
                if call.getFloat("iso") != nil || call.getDouble("shutter") != nil,
                   dev.isExposureModeSupported(.custom) {
                    let iso = call.getFloat("iso").map { min(max($0, fmt.minISO), fmt.maxISO) } ?? AVCaptureDevice.currentISO
                    var duration = AVCaptureDevice.currentExposureDuration
                    if let s = call.getDouble("shutter") {
                        let clamped = min(max(s, CMTimeGetSeconds(fmt.minExposureDuration)), CMTimeGetSeconds(fmt.maxExposureDuration))
                        duration = CMTimeMakeWithSeconds(clamped, preferredTimescale: 1_000_000)
                    }
                    dev.setExposureModeCustom(duration: duration, iso: iso, completionHandler: nil)
                }
                if call.getBool("autoExposure") == true, dev.isExposureModeSupported(.continuousAutoExposure) {
                    dev.exposureMode = .continuousAutoExposure
                }
                if let pos = call.getFloat("focus"), dev.isLockingFocusWithCustomLensPositionSupported {
                    dev.setFocusModeLocked(lensPosition: min(max(pos, 0), 1), completionHandler: nil)
                }
                if call.getBool("autoFocus") == true, dev.isFocusModeSupported(.continuousAutoFocus) {
                    dev.focusMode = .continuousAutoFocus
                }
                if let wbLock = call.getBool("whiteBalanceLock") {
                    let mode: AVCaptureDevice.WhiteBalanceMode = wbLock ? .locked : .continuousAutoWhiteBalance
                    if dev.isWhiteBalanceModeSupported(mode) { dev.whiteBalanceMode = mode }
                }
                call.resolve([
                    "iso": dev.iso,
                    "shutter": CMTimeGetSeconds(dev.exposureDuration),
                    "exposureBias": dev.exposureTargetBias,
                    "focus": dev.lensPosition,
                    "whiteBalanceLocked": dev.whiteBalanceMode == .locked,
                ])
            } catch {
                call.reject(error.localizedDescription)
            }
        }
    }

    // MARK: - Save exports to Photos

    @objc func saveToPhotos(_ call: CAPPluginCall) {
        guard let b64 = call.getString("data"), let data = Data(base64Encoded: b64) else {
            call.reject("Nothing to save."); return
        }
        let name = call.getString("fileName") ?? "Kinora.jpg"
        let ext = (name as NSString).pathExtension.lowercased()
        let isVideo = ["mp4", "mov", "m4v"].contains(ext)
        PHPhotoLibrary.requestAuthorization(for: .addOnly) { status in
            guard status == .authorized || status == .limited else {
                call.reject("Kinora can't add to Photos. Allow it in Settings › Kinora › Photos.")
                return
            }
            let url = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString + "." + (ext.isEmpty ? "jpg" : ext))
            do { try data.write(to: url) } catch { call.reject(error.localizedDescription); return }
            PHPhotoLibrary.shared().performChanges({
                let request = PHAssetCreationRequest.forAsset()
                let options = PHAssetResourceCreationOptions()
                options.originalFilename = name
                request.addResource(with: isVideo ? .video : .photo, fileURL: url, options: options)
            }) { ok, error in
                try? FileManager.default.removeItem(at: url)
                if ok { call.resolve() } else { call.reject(error?.localizedDescription ?? "Saving to Photos failed.") }
            }
        }
    }
}
