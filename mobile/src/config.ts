/**
 * Single source of truth for where the dev backend lives.
 *
 * Every platform talks to 127.0.0.1. On the iOS Simulator that is the host
 * Mac already; on Android (emulator or USB device) forward the backend ports
 * once per boot/connection:
 *
 *   for p in 3000 8002 8082 8108 8090; do adb reverse tcp:$p tcp:$p; done
 *
 * (10.0.2.2 would work for the emulator's live map, but Martin serves the
 * style files used for offline downloads with 127.0.0.1 baked in, and
 * MapLibre keys its offline cache by URL — so one consistent host is the only
 * way offline packs work. It also keeps USB-attached phones working.)
 * A phone on Wi-Fi only needs a LAN IP / deployed URL here instead.
 */
export const BACKEND_HOST = '127.0.0.1';

export const MARTIN_URL = `http://${BACKEND_HOST}:3000`;
export const VALHALLA_URL = `http://${BACKEND_HOST}:8002`;
export const NOMINATIM_URL = `http://${BACKEND_HOST}:8082`;
export const TYPESENSE_URL = `http://${BACKEND_HOST}:8108`;
export const SHARING_URL = `http://${BACKEND_HOST}:8090`;
