import { Architects_Daughter } from "next/font/google";

/** An architect's lettering, for the pencil look's headings. Only fetched
 *  by a page that shows some. */
export const lettering = Architects_Daughter({ variable: "--font-lettering", weight: "400", subsets: ["latin"], preload: false });
