// components/PopAdsScript.jsx
import { useEffect } from "react";
import { scheduleAfterRender } from "../utils/deferAdLoad";

const PopAdsScript = () => {
  useEffect(() => {
    let active = true;
    const cancel = scheduleAfterRender(() => {
      if (window.__anchorPopAdsLoaded) return;
      window.__anchorPopAdsLoaded = true;
      fetch("/api/popads-script")
        .then((res) => res.text())
        .then((jsCode) => {
          if (!active || !jsCode) return;
          const script = document.createElement("script");
          script.type = "text/javascript";
          script.setAttribute("data-cfasync", "false");
          script.innerHTML = jsCode;
          document.body.appendChild(script);
        })
        .catch((err) => {
          console.error("Failed to inject PopAds script:", err.message);
        });
    }, 2000);

    return () => {
      active = false;
      cancel();
    };
  }, []);

  return null;
};

export default PopAdsScript;
