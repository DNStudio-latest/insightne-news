// A reporter's page: their name and the original stories they wrote, newest first, 18 at a time.
import { notFound } from "next/navigation";
import { db } from "../../../../lib/db.js";
import { site } from "../../../../lib/site-cache.js";
import { settings, slugify, editorName } from "../../../../lib/config.js";
import { PageShell, SectionHead, StoryGrid } from "../../../components.js";
import { staffTitle } from "../../../../lib/staff.js";

export const dynamic = "force-dynamic"; // which page of stories comes from the address (?page=2)
const PER_PAGE = 18;

export async function generateMetadata({ params }) {
  const { slug } = await params;
  const { name } = await site.byReporter(slug, 1, PER_PAGE);
  if (!name) return { title: "Reporter" };
  return { title: name, description: `Reports by ${name} for ${settings.siteName}.`, alternates: { canonical: `/author/${slug}` } };
}

export default async function AuthorPage({ params, searchParams }) {
  const { slug } = await params;
  const page = Math.max(1, Number((await searchParams).page) || 1);
  const { name: byline, total, stories } = await site.byReporter(slug, page, PER_PAGE);
  const editors = await db.listEditors().catch(() => []);
  const known = [editorName, ...editors.map((e) => e.name)].find((n) => n && slugify(n) === slug);
  const name = byline || known;
  if (!name) notFound();
  const person = editors.find((e) => slugify(e.name) === slug);
  const role = name === editorName ? `Editor, ${settings.siteName}` : `${staffTitle(person)}, ${settings.siteName}`;
  const schema = {
    "@context": "https://schema.org",
    "@type": "Person",
    name,
    jobTitle: role,
    worksFor: { "@type": "NewsMediaOrganization", name: settings.siteName, url: settings.siteUrl },
    url: `${settings.siteUrl}/author/${slug}`,
  };
  return (
    <PageShell>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(schema).replace(/</g, "\\u003c") }} />
      <SectionHead title={name} />
      <p className="note" style={{ marginTop: -4, marginBottom: 18 }}>
        {role} · {total} {total === 1 ? "report" : "reports"}
      </p>
      {stories.length ? <StoryGrid stories={stories} /> : <div className="empty">No reports yet.</div>}
      {total > page * PER_PAGE && (
        <div className="pager">
          <a href={`/author/${slug}?page=${page + 1}`}>Load more stories →</a>
        </div>
      )}
    </PageShell>
  );
}
