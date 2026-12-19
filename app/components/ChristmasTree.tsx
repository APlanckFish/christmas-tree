import { useEffect, useRef, useState } from "react";
import { createScene, type TreeControls } from "./tree/scene";

export default function ChristmasTree(props: TreeControls) {
  const containerRef = useRef<HTMLDivElement>(null);
  const controls = useRef(props);
  const [isInitialized, setIsInitialized] = useState(false);

  useEffect(() => {
    controls.current = props;
  }, [props]);

  useEffect(() => {
    const container = containerRef.current!;
    let dispose: (() => void) | undefined;
    const frame = requestAnimationFrame(() => {
      dispose = createScene(container, controls, () => setIsInitialized(true));
    });
    return () => {
      cancelAnimationFrame(frame);
      dispose?.();
    };
  }, []);

  return (
    <>
      <div ref={containerRef} className="christmas-tree-container" />
      {!isInitialized && (
        <div className="tree-loader">
          <div className="tree-spinner"></div>
          <div className="tree-loader-text">Loading Christmas Magic...</div>
        </div>
      )}
    </>
  );
}
