import { hub } from "./assignments.js";
export function notices(view, review = false) {
  hub(view, "notices", review);
}
