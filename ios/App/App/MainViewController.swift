import UIKit
import Capacitor

/// The app's web view controller: registers Kinora's own native plugins and
/// keeps the camera preview (if showing) sized to the screen.
class MainViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(KinoraCameraPlugin())
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        view.layer.sublayers?.filter { $0.name == "kinoraPreview" }.forEach { $0.frame = view.bounds }
    }
}
