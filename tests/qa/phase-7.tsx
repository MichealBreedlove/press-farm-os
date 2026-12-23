import React from "react";
import { createRoot } from "react-dom/client";
import "@/app/globals.css";
import "@/app/pressfarm-tokens.css";
import { Review } from "@/app/about/phase-7/Review";
import { SignupForm } from "@/app/signup/SignupForm";

const query = new URLSearchParams(window.location.search);
createRoot(document.getElementById("root")!).render(
  query.has("signup") ? <SignupForm preview restaurants={query.has("empty") ? [] : [
    { id:"press", name:"PRESS" }, { id:"understudy", name:"Understudy" },
  ]} /> : <Review view={query.get("view") ?? undefined} />
);
