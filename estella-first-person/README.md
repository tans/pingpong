## First-person Estella game source

The main project wires the 11-point match to the Estella 3D court, with a browser pointer/touch/keyboard adapter and the existing optional WT901 BLE session/calibration. The two-ball drop diagnostic is separated under `diagnostic/`. Export/browser and real hardware are still unverified; no distribution until both web modes are ready.

Targets after court validation:

| Target | Keep | Test before replacing |
| --- | --- | --- |
| First-person H5 / old playtests | Same routes and distinct original gameplay, pointer/touch/keyboard, browser Bluetooth | Camera, ball and paddle contact, full scoring cycle, physical WT901 reconnect where used |
| WeChat Mini Game | Existing AppID and wx touch/BLE/storage | Engine export in WeChat DevTools, then device input and lifecycle |
| Desktop macOS / Windows | Native Bluetooth receiver, calibration/storage and platform installers | Tauri host feeds Estella game, not a second physics runtime; verify packaging and test with controller on both operating systems |
| Side-view H5 | Its own timing-free continuous rally and super-ball rules | Keep in the independent 2D scene, not a forced first-person rules change |

The existing Cannon court is also used for recorded contact rewind. Port this deliberately: use a short stamped input/state history with an explicit late-delivery policy, not two simultaneously active solvers or an unverified global timing change. Do not disable any old entry until the corresponding replacement is verified. No new login, no camera.
