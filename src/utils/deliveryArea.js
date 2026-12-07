import env from "../config/env.js";

/* Cities the store delivers to (env DELIVERY_CITIES, default "Pano Akil").
   Matching ignores case, spaces and punctuation, so "pano-akil" or
   "PanoAkil" also count. */
const normalize = (city = "") => String(city).toLowerCase().replace(/[^a-z]/g, "");

export const isDeliveryCity = (city) => env.DELIVERY_CITIES.some((c) => normalize(c) === normalize(city));

export const deliveryAreaMessage = () => `We currently deliver only in ${env.DELIVERY_CITIES.join(", ")}`;
