import Foundation
import Capacitor
import AVFoundation
import CoreImage
import ImageIO
import Photos
import UIKit

/// Kinora's RAW camera.
///
/// - Live preview: an AVCaptureVideoPreviewLayer behind the (transparent) web view.
/// - Capture: Apple ProRAW, Bayer RAW, or HEIF via AVCapturePhotoOutput.
/// - Develop: RAW is rendered with CIRAWFilter with Apple's tone curve ("boost"),
///   sharpening and local tone mapping switched off, one stop darker so the
///   highlights keep their headroom. The web Lab restores that stop (sourceGain 2)
///   and applies the film look to untouched scene light.
@objc(KinoraCameraPlugin)
public class KinoraCameraPlugin: CAPPlugin, CAPBridgedPlugin, AVCapturePhotoCaptureDelegate {
    public let identifier = "KinoraCameraPlugin"
    public let jsName = "KinoraCamera"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "start", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "capture", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setControls", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "saveToPhotos", returnType: CAPPluginReturnPromise),
    ]

    /// Exposure the developed image is pulled down by, restored by the Lab (2 = one stop).
    private static let headroomGain: Double = 2
    /// Long edge of the developed image handed to the Lab (the DNG keeps full resolution).
    private static let developedLongEdge: CGFloat = 4032

    private let session = AVCaptureSession()
    private let photoOutput = AVCapturePhotoOutput()
    private var device: AVCaptureDevice?
    private var input: AVCaptureDeviceInput?
    private var previewLayer: AVCaptureVideoPreviewLayer?
    private let sessionQueue = DispatchQueue(label: "app.kinora.camera.session")
    private let lock = NSLock()
    private var pending: [Int64: (call: CAPPluginCall, format: String)] = [:]
    private let ciContext = CIContext(options: [.workingColorSpace: CGColorSpace(name: CGColorSpace.extendedLinearSRGB)!])

    // MARK: - Session

    @objc func start(_ call: CAPPluginCall) {
        let lens = call.getString("lens") ?? "wide"
        let position: AVCaptureDevice.Position = call.getString("position") == "front" ? .front : .back
        AVCaptureDevice.requestAccess(for: .video) { granted in
            guard granted else {
                call.reject("Camera access is off. Turn it on in Settings › Kinora › Camera.")
                return
            }
            self.sessionQueue.async {
                do {
                    try self.configure(lens: lens, position: position)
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

    private func configure(lens: String, position: AVCaptureDevice.Position) throws {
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
        session.beginConfiguration()
        defer { session.commitConfiguration() }
        session.sessionPreset = .photo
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
        photoOutput.maxPhotoQualityPrioritization = .quality
        if #available(iOS 16.0, *), let maxDim = dev.activeFormat.supportedMaxPhotoDimensions.last {
            photoOutput.maxPhotoDimensions = maxDim
        }
        // ProRAW must be switched on after the output joins the session
        photoOutput.isAppleProRAWEnabled = photoOutput.isAppleProRAWSupported
    }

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
        ]
    }

    // MARK: - Preview behind the web view

    private func showPreview() {
        guard let vc = bridge?.viewController, let webView = bridge?.webView else { return }
        if previewLayer == nil {
            let layer = AVCaptureVideoPreviewLayer(session: session)
            layer.videoGravity = .resizeAspect
            layer.name = "kinoraPreview"
            previewLayer = layer
        }
        guard let layer = previewLayer else { return }
        layer.frame = vc.view.bounds
        if layer.superlayer == nil { vc.view.layer.insertSublayer(layer, at: 0) }
        vc.view.backgroundColor = .black
        webView.isOpaque = false
        webView.backgroundColor = .clear
        webView.scrollView.backgroundColor = .clear
    }

    private func hidePreview() {
        previewLayer?.removeFromSuperlayer()
        guard let webView = bridge?.webView else { return }
        webView.isOpaque = true
        webView.backgroundColor = UIColor(red: 0.06, green: 0.06, blue: 0.063, alpha: 1)
    }

    // MARK: - Capture

    @objc func capture(_ call: CAPPluginCall) {
        let format = call.getString("format") ?? "proraw"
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
            self.lock.lock(); self.pending[settings.uniqueID] = (call, used); self.lock.unlock()
            self.photoOutput.capturePhoto(with: settings, delegate: self)
        }
    }

    private func take(_ id: Int64) -> (call: CAPPluginCall, format: String)? {
        lock.lock(); defer { lock.unlock() }
        return pending.removeValue(forKey: id)
    }

    public func photoOutput(_ output: AVCapturePhotoOutput, didFinishProcessingPhoto photo: AVCapturePhoto, error: Error?) {
        guard let job = take(photo.resolvedSettings.uniqueID) else { return }
        if let error = error { job.call.reject(error.localizedDescription); return }
        guard let data = photo.fileDataRepresentation() else { job.call.reject("The photo came back empty."); return }
        DispatchQueue.global(qos: .userInitiated).async {
            do {
                let result = try self.store(data: data, isRaw: photo.isRawPhoto, format: job.format)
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

    private func store(data: Data, isRaw: Bool, format: String) throws -> [String: Any] {
        let dir = try shotsFolder()
        let stamp = Int(Date().timeIntervalSince1970 * 1000)
        let original = dir.appendingPathComponent("KIN_\(stamp).\(isRaw ? "dng" : "heic")")
        try data.write(to: original)
        let developed = dir.appendingPathComponent("KIN_\(stamp)_dev.\(isRaw ? "png" : "jpg")")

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
            guard let png = ciContext.pngRepresentation(of: image, format: .RGBA8, colorSpace: CGColorSpace(name: CGColorSpace.sRGB)!) else {
                throw NSError(domain: "KinoraCamera", code: 12, userInfo: [NSLocalizedDescriptionKey: "The developed photo couldn't be saved."])
            }
            try png.write(to: developed)
        } else {
            guard let heif = CIImage(data: data, options: [.applyOrientationProperty: true]),
                  let jpg = ciContext.jpegRepresentation(of: heif, colorSpace: CGColorSpace(name: CGColorSpace.sRGB)!,
                                                         options: [kCGImageDestinationLossyCompressionQuality as CIImageRepresentationOption: 0.95]) else {
                throw NSError(domain: "KinoraCamera", code: 13, userInfo: [NSLocalizedDescriptionKey: "The photo couldn't be saved."])
            }
            image = heif
            try jpg.write(to: developed)
        }
        return [
            "developedPath": developed.absoluteString,
            "originalPath": original.absoluteString,
            "format": format,
            "width": Int(image.extent.width),
            "height": Int(image.extent.height),
            "gain": isRaw ? Self.headroomGain : 1,
            "raw": isRaw,
        ]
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
