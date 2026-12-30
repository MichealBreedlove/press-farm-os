import {createRoot} from "react-dom/client";
import Review from "@/app/about/phase-10/Review";
import "@/app/globals.css";
import "@/app/pressfarm-tokens.css";
createRoot(document.getElementById("root")!).render(<Review view={new URLSearchParams(location.search).get("view")??undefined}/>);
