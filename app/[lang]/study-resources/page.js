import { notFound } from "next/navigation";
import { settings } from "../../../lib/config.js";
import { InfoPage } from "../../info.js";

// Study materials by other teachers on Testkart, linked with the owner's Testkart affiliate links.
// Every link is marked rel="sponsored" and the page says plainly that these are affiliate links.
// It shows only while settings.json has "studyResources": { "running": true }; the items come from the same block.
// Not indexed by search engines: it is a short page to link from the channels, not a news page.
export const metadata = {
  title: "Study resources for exam aspirants",
  description: "Study notes by other teachers on Testkart. These are affiliate links.",
  alternates: { canonical: "/study-resources" },
  robots: { index: false, follow: true },
};

export default function StudyResourcesPage() {
  const block = settings.studyResources;
  if (block?.running !== true || !block.items?.length) notFound();
  return (
    <InfoPage title="Study resources for exam aspirants">
      <p>
        Many of our readers are preparing for competitive exams. These are study materials by other teachers on Testkart that may help.
      </p>
      <p>
        <strong>Affiliate links.</strong> If you buy through a link on this page, {settings.siteName} earns a reward from Testkart.
        The seller sets the price on Testkart. We did not write this material and we do not guarantee it, so please read the
        product page before you buy.
      </p>
      <ul>
        {block.items.map((item) => (
          <li key={item.url}>
            <strong>{item.title}</strong>
            <br />
            {item.type} by {item.seller} · Rs {item.price}
            <br />
            <a href={item.url} target="_blank" rel="sponsored nofollow noopener">View on Testkart (affiliate link)</a>
          </li>
        ))}
      </ul>
      <p>Prices were checked on {block.checked}. They may change, so check the price on Testkart.</p>
      {block.tools?.length ? (
        <>
          <h2>Tools we use</h2>
          <p>
            <strong>Affiliate links.</strong> If you sign up through a link below, {settings.siteName} may earn a reward.
            It costs you nothing extra.
          </p>
          <ul>
            {block.tools.map((tool) => (
              <li key={tool.url}>
                <strong>{tool.title}</strong>
                <br />
                {tool.text}
                <br />
                <a href={tool.url} target="_blank" rel="sponsored nofollow noopener">Visit {tool.title} (affiliate link)</a>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </InfoPage>
  );
}
export const revalidate = 60;
