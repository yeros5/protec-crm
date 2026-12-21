// Vercel sends every /api/* request here (see vercel.json); lib/router.js does the routing.
import { handle } from "../lib/router.js";
export default function handler(req, res) { return handle(req, res); }
