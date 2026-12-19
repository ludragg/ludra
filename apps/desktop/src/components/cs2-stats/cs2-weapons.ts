import ak47 from "@/assets/cs2/weapons/ak47.png";
import awp from "@/assets/cs2/weapons/awp.png";
import deagle from "@/assets/cs2/weapons/deagle.png";
import glock from "@/assets/cs2/weapons/glock.png";
import hkp2000 from "@/assets/cs2/weapons/hkp2000.png";
import m4a1 from "@/assets/cs2/weapons/m4a1.png";

const weaponImages: Record<string, string> = {
  ak47,
  awp,
  deagle,
  glock,
  hkp2000,
  m4a1,
};

export function weaponImageOf(id: string): string | null {
  return weaponImages[id] ?? null;
}
