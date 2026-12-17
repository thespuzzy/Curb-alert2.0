import GameApp from "@/components/GameApp";
import ServiceWorker from "@/components/ServiceWorker";
import { useEffect } from "react";
import { installMobileHost } from "@/lib/mobile-host";

function App() {
  useEffect(installMobileHost, []);
  return (
    <>
      <GameApp />
      <ServiceWorker />
    </>
  );
}

export default App;
