import UIKit
import Capacitor

/// The app's web view controller: registers Kinora's own native plugins and
/// keeps the camera's live view (an MTKView behind the web view) sized to the screen.
class MainViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(KinoraCameraPlugin())
        bridge?.registerPluginInstance(KinoraStorePlugin())
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        view.subviews.filter { $0.accessibilityIdentifier == "kinoraPreview" }.forEach { $0.frame = view.bounds }
    }
}
