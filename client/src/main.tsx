import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";
import "./styles/darkroom.css";
import "./styles/develop.css";
import "./styles/onboarding.css";
import "./styles/looks.css";
import "./styles/community.css";
import "./styles/me.css";
import "./styles/skins.css";
import "./styles/extras.css";
import { installApiBase, installNativeSave, installPurchaseVisibility } from "./lib/native/platform";
import { loadExperiments } from "./lib/experiments";

installApiBase();
installNativeSave();
installPurchaseVisibility();

// Pages with A/B experiments wait briefly for the experiment config (index.html
// preloads it there), so a visitor never sees one variant swap for another.
// Other pages render at once; the config still loads in the background.
const EXPERIMENT_PAGES = ["/", "/welcome", "/upgrade"];
const ready = EXPERIMENT_PAGES.includes(location.pathname) ? loadExperiments(400) : (void loadExperiments(0), Promise.resolve());
void ready.then(() => createRoot(document.getElementById("root")!).render(<App />));
