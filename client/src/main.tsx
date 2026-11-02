import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";
import { installApiBase, installNativeSave } from "./lib/native/platform";

installApiBase();
installNativeSave();

createRoot(document.getElementById("root")!).render(<App />);
