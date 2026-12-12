import { settings } from "../../../lib/config.js";
import { InfoPage, Email, publisher } from "../../info.js";

export const metadata = {
  title: "Advertise with us",
  description: `Reach readers across Northeast India with ${settings.siteName}: website, WhatsApp channel and YouTube.`,
  alternates: { canonical: "/advertise" },
};

// Prices in Rs. Leave a price as null until it is decided: the page then shows "On request" instead.
const RATES = [
  { placement: "Sidebar banner (desktop and mobile)", price: null, unit: "per month", note: "Shown on story pages." },
  { placement: "Top banner on the front page", price: null, unit: "per month", note: "One advertiser at a time." },
  { placement: "Sponsored story", price: null, unit: "one-time", note: "You supply the text; our editors approve it; marked “Sponsored”." },
  { placement: "Newsletter or WhatsApp mention", price: null, unit: "per send", note: "Marked “Sponsored”." },
  { placement: "Local event listing", price: null, unit: "one-time", note: "Marked “Advertisement”." },
];

const cell = { padding: "8px 10px", borderBottom: "1px solid rgba(128,128,128,.3)", verticalAlign: "top" };

export default function AdvertisePage() {
  return (
    <InfoPage title="Advertise with us">
      <p>
        {settings.siteName} reaches readers across the eight states of Northeast India, with news in English, বাংলা, हिन्दी,
        অসমীয়া and नेपाली. Local businesses, institutions, schools, hospitals and event organisers can reach this audience with us.
      </p>
      <h2>Ways to advertise</h2>
      <ul>
        <li><strong>Website banners</strong> on the front page, section pages and story pages.</li>
        <li><strong>Sponsored stories</strong> about your business or event, written with you and clearly labelled “Sponsored”.</li>
        <li><strong>Event promotion</strong> for festivals, exhibitions, admissions, sales and openings.</li>
        <li>
          <strong>Video</strong> on our YouTube channel, <a href={settings.youtubeUrl}>{settings.youtubeName}</a>.
        </li>
      </ul>
      <h2>Our advertising rules</h2>
      <ul>
        <li>Every advertisement and sponsored story is clearly marked, so readers can always tell it apart from news.</li>
        <li>Advertisers never decide what we report. Our news team works independently of advertising.</li>
        <li>We do not accept advertisements for anything illegal, for gambling or betting, or that are misleading, hateful or indecent.</li>
        <li>Links in paid content are marked so that search engines do not count them as our own recommendations. We do not sell links that pass search ranking.</li>
      </ul>
      <h2>Rate card</h2>
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead>
          <tr>
            {["Placement", "Price", "Notes"].map((h) => (
              <th key={h} style={{ textAlign: "left", padding: "8px 10px", borderBottom: "2px solid rgba(128,128,128,.5)" }}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {RATES.map((r) => (
            <tr key={r.placement}>
              <td style={cell}>{r.placement}</td>
              <td style={{ ...cell, whiteSpace: "nowrap" }}>{r.price == null ? "On request" : `Rs ${r.price.toLocaleString("en-IN")} ${r.unit}`}</td>
              <td style={cell}>{r.note}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>Bookings are for at least one month and are paid in advance. Bookings are non-refundable once the advertisement is live.</p>
      <h2>Contact for rates</h2>
      <p>
        Email <Email value={publisher.email} /> with your name, business and what you would like to promote. We will reply with
        options and rates.
      </p>
    </InfoPage>
  );
}
export const revalidate = 60; // the header shows live items, so the page is refreshed every minute
