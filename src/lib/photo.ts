// Foto de la homenajeada: vive FUERA de /public (private/homenajeada.jpg) para que no la
// pueda abrir cualquiera con el link. La sirve /api/foto sólo a invitados aprobados.

import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";

export const PHOTO_PATH = path.join(process.cwd(), "private", "homenajeada.jpg");
export const PHOTO_PLACEHOLDER = "/homenajeada-placeholder.svg";

export const hasHonoreePhoto = () => existsSync(PHOTO_PATH);
export const readHonoreePhoto = () => readFile(PHOTO_PATH);
