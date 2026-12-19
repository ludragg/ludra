import deDust2 from "@/assets/cs2/de_dust2.jpg";
import deInferno from "@/assets/cs2/de_inferno.jpg";
import deNuke from "@/assets/cs2/de_nuke.jpg";
import deTrain from "@/assets/cs2/de_train.jpg";
import deVertigo from "@/assets/cs2/de_vertigo.jpg";

const mapImages: Record<string, string> = {
  de_dust2: deDust2,
  de_inferno: deInferno,
  de_nuke: deNuke,
  de_train: deTrain,
  de_vertigo: deVertigo,
};

export function mapImageOf(id: string): string | null {
  return mapImages[id] ?? null;
}
