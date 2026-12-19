/**
 * Copyright 2018 Google Inc. All Rights Reserved.
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *     http://www.apache.org/licenses/LICENSE-2.0
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

// If the loader is already loaded, just stop.
if (!self.define) {
  let registry = {};

  // Used for `eval` and `importScripts` where we can't get script URL by other means.
  // In both cases, it's safe to use a global var because those functions are synchronous.
  let nextDefineUri;

  const singleRequire = (uri, parentUri) => {
    uri = new URL(uri + ".js", parentUri).href;
    return registry[uri] || (
      
        new Promise(resolve => {
          if ("document" in self) {
            const script = document.createElement("script");
            script.src = uri;
            script.onload = resolve;
            document.head.appendChild(script);
          } else {
            nextDefineUri = uri;
            importScripts(uri);
            resolve();
          }
        })
      
      .then(() => {
        let promise = registry[uri];
        if (!promise) {
          throw new Error(`Module ${uri} didn’t register its module`);
        }
        return promise;
      })
    );
  };

  self.define = (depsNames, factory) => {
    const uri = nextDefineUri || ("document" in self ? document.currentScript.src : "") || location.href;
    if (registry[uri]) {
      // Module is already loading or loaded.
      return;
    }
    let exports = {};
    const require = depUri => singleRequire(depUri, uri);
    const specialDeps = {
      module: { uri },
      exports,
      require
    };
    registry[uri] = Promise.all(depsNames.map(
      depName => specialDeps[depName] || require(depName)
    )).then(deps => {
      factory(...deps);
      return exports;
    });
  };
}
define(['./workbox-f0c192c2'], (function (workbox) { 'use strict';

  self.addEventListener('message', event => {
    if (event.data && event.data.type === 'SKIP_WAITING') {
      self.skipWaiting();
    }
  });

  /**
   * The precacheAndRoute() method efficiently caches and responds to
   * requests for URLs in the manifest.
   * See https://goo.gl/S9QRab
   */
  workbox.precacheAndRoute([{
    "url": "pwa-maskable-512x512.png",
    "revision": "0c07576de10cf42aebafac4e40a40d8c"
  }, {
    "url": "pwa-512x512.png",
    "revision": "872fd30f5f3853bcd44a2248b3083581"
  }, {
    "url": "pwa-192x192.png",
    "revision": "e894a37b0a90d70f98fbbca95c5b5e02"
  }, {
    "url": "index.html",
    "revision": "a13811921512e819993daf804956f246"
  }, {
    "url": "icon.svg",
    "revision": "da68fab4352beac3eb90786212099792"
  }, {
    "url": "apple-touch-icon.png",
    "revision": "80391ad6e740d90df4c0208c98d36e46"
  }, {
    "url": "assets/workbox-window.prod.es5-Bd17z0YL.js",
    "revision": null
  }, {
    "url": "assets/web-XKYS4dg5.js",
    "revision": null
  }, {
    "url": "assets/web-DX4xfPxT.js",
    "revision": null
  }, {
    "url": "assets/web-CVb4IZxB.js",
    "revision": null
  }, {
    "url": "assets/web-BEevXgDQ.js",
    "revision": null
  }, {
    "url": "assets/web-8bD4u80F.js",
    "revision": null
  }, {
    "url": "assets/useBarcodeScanner-Cp7bfpck.js",
    "revision": null
  }, {
    "url": "assets/router-C86H_7cp.js",
    "revision": null
  }, {
    "url": "assets/rolldown-runtime-Dl_DZoUm.js",
    "revision": null
  }, {
    "url": "assets/react-vendor-W9Wp53AR.js",
    "revision": null
  }, {
    "url": "assets/printHelpers-B-_J0H30.js",
    "revision": null
  }, {
    "url": "assets/index-BgA_Ph46.css",
    "revision": null
  }, {
    "url": "assets/index-BPNCCc1F.js",
    "revision": null
  }, {
    "url": "assets/firebase-firestore-BpQUtLBq.js",
    "revision": null
  }, {
    "url": "assets/firebase-core-CVV_1Ok-.js",
    "revision": null
  }, {
    "url": "assets/esm-CIvpbxaR.js",
    "revision": null
  }, {
    "url": "assets/UpgradeInlineBanner-B0fgz19x.js",
    "revision": null
  }, {
    "url": "assets/TransactionsPage-DRHsXvMV.js",
    "revision": null
  }, {
    "url": "assets/TradePage-C4LOVxa1.js",
    "revision": null
  }, {
    "url": "assets/SettingsPage-CEMAtVsm.js",
    "revision": null
  }, {
    "url": "assets/ReportsPage-V_m0auST.js",
    "revision": null
  }, {
    "url": "assets/ProductsPage-DuyUIO3v.js",
    "revision": null
  }, {
    "url": "assets/PrintReceipt-D4RLR2VV.js",
    "revision": null
  }, {
    "url": "assets/LowStockPage-1JMBFSRt.js",
    "revision": null
  }, {
    "url": "assets/LoginPage-DIb2Iq0I.js",
    "revision": null
  }, {
    "url": "assets/HomePage-CgDWMXhC.js",
    "revision": null
  }, {
    "url": "assets/DebtsPage-DuuxwRlc.js",
    "revision": null
  }, {
    "url": "assets/AppShell-c55k89c8.js",
    "revision": null
  }, {
    "url": "assets/AdminPage-BjbyrO1k.js",
    "revision": null
  }, {
    "url": "apple-touch-icon.png",
    "revision": "80391ad6e740d90df4c0208c98d36e46"
  }, {
    "url": "icon.svg",
    "revision": "da68fab4352beac3eb90786212099792"
  }, {
    "url": "pwa-192x192.png",
    "revision": "e894a37b0a90d70f98fbbca95c5b5e02"
  }, {
    "url": "pwa-512x512.png",
    "revision": "872fd30f5f3853bcd44a2248b3083581"
  }, {
    "url": "pwa-maskable-512x512.png",
    "revision": "0c07576de10cf42aebafac4e40a40d8c"
  }, {
    "url": "manifest.webmanifest",
    "revision": "8ae1d2c6ef0de5ba8ba066583d78195e"
  }], {});
  workbox.cleanupOutdatedCaches();
  workbox.registerRoute(new workbox.NavigationRoute(workbox.createHandlerBoundToURL("index.html")));

}));
