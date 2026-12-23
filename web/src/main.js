import { mount } from "svelte";
import "@fontsource-variable/anek-latin/standard.css";
import "@fontsource-variable/anek-devanagari/wght.css";
import "maplibre-gl/dist/maplibre-gl.css";
import "./app.css";
import App from "./App.svelte";
import { countVisit } from "./lib/visits.svelte.js";

countVisit();
mount(App, { target: document.getElementById("app") });
