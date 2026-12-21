import type { AnchorHTMLAttributes } from "react";
/** Test fixture only: no Next router, sessions, backend or network requests. */
export default function Link({prefetch: _prefetch, ...props}: AnchorHTMLAttributes<HTMLAnchorElement>&{prefetch?:boolean}) {
  return <a {...props}/>;
}
