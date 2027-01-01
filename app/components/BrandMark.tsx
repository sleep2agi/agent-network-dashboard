// Use the client's artwork at its intended sizes. CSS picks the correct
// variant even before hydration and only the active image is requested.
export function BrandMark({ size }: { size: number }) {
  return <span aria-hidden className="anet-mark" data-small={size <= 32} style={{ width: size, height: size }} />;
}
