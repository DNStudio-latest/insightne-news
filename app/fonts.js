// The site's fonts, shared by the public layout and the admin layout.
import { Roboto, Source_Serif_4, Noto_Serif_Bengali, Noto_Sans_Bengali, Inter } from "next/font/google";

// The logo stays in Roboto; headlines use a strong serif that is easy to read at every size.
const logo = Roboto({ subsets: ["latin"], weight: ["800"], variable: "--font-logo", display: "swap" });
const headline = Source_Serif_4({ subsets: ["latin"], weight: ["700"], variable: "--font-headline", display: "swap" });
const sans = Inter({ subsets: ["latin"], variable: "--font-sans", display: "swap" });
// Bengali letters: loaded with the site, so Bengali looks the same on every phone and computer
// Bengali letters (300 KB) are fetched only when a page has Bengali text, not ahead of the photo on every page.
const bnSerif = Noto_Serif_Bengali({ subsets: ["bengali"], weight: ["600", "700"], variable: "--font-bn-serif", display: "swap", preload: false });
const bnSans = Noto_Sans_Bengali({ subsets: ["bengali"], weight: ["400", "500", "600", "700"], variable: "--font-bn-sans", display: "swap", preload: false });

export const fontClasses = `${logo.variable} ${headline.variable} ${sans.variable} ${bnSerif.variable} ${bnSans.variable}`;
