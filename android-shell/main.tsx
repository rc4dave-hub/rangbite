import "./fonts.css";
import "@/styles.css";
import { createRoot } from "react-dom/client";
import { RangbiteApp } from "@/components/rangbite-app";

const root = document.getElementById("root");
if (root) createRoot(root).render(<RangbiteApp />);
