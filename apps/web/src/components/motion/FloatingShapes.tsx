// Decorative glows and rings for dark hero surfaces. Pure CSS (no images, no script); hidden from assistive
// technology. The wrapper carries data-parallax so the shapes drift slightly with the pointer.
export function FloatingShapes() {
  return (
    <div className="mo-shapes" aria-hidden="true">
      <div data-parallax="shapes" style={{ position: "absolute", inset: 0 }}>
        <span className="mo-blob mo-blob-1" />
        <span className="mo-blob mo-blob-2" />
        <span className="mo-blob mo-blob-3" />
        <span className="mo-ring" />
      </div>
    </div>
  );
}
