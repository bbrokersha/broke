/**
 * The onboard profile of a physical G102 LIGHTSYNC (046d:c092), as BROKE read
 * it on 2026-12-31: 255 bytes, checksum 0x2470, Wave in both lighting entries.
 */
export function g102Profile() {
  const b: number[] = Array(255).fill(0xff);
  const put = (at: number, hex: string) =>
    hex.match(/../g)!.forEach((h, i) => (b[at + i] = parseInt(h, 16)));
  put(0, "010100900120034006800c0000ffffffff00");
  put(32, "8001000180010002800100048001000880010010" + "9005ffff");
  put(208, "04000000000000400" + "1001f" + "04000000000000400" + "1001f00");
  put(253, "2470");
  return b;
}
