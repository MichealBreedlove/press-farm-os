import type { ImgHTMLAttributes } from "react";

/** next/image for the browser fixtures. Only fixtures that set window.showPictures draw pictures. */
type Props = ImgHTMLAttributes<HTMLImageElement> & { fill?: boolean; priority?: boolean; unoptimized?: boolean; quality?: number };
export default function Image({ fill, priority: _p, unoptimized: _u, quality: _q, alt = "", style, ...rest }: Props) {
  if (!(window as unknown as { showPictures?: boolean }).showPictures) return null;
  // This isolated Vite fixture stands in for next/image and has no Next optimizer.
  // eslint-disable-next-line @next/next/no-img-element
  return <img {...rest} alt={alt} style={fill ? { position: "absolute", inset: 0, width: "100%", height: "100%", ...style } : style} />;
}
