import { cache } from "react";
import { registerTerra } from "./register-terra";
import { readImports } from "./terra-catalog";

export const prepareCatalog = cache(async () => {
  const {entries} = await readImports();
  registerTerra(entries);
  return entries;
});
