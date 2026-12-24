import { notFound } from "next/navigation";
import { site } from "../../../../lib/site-cache.js";
import { settings, generalRegion, categoryFromSlug, sectionFilter, slugify } from "../../../../lib/config.js";
import { PageShell, SectionHead, StoryGrid } from "../../../components.js";
import { initLang, tr } from "../../../../lib/lang.js";
import { alternatesFor } from "../../../../lib/seo.js";

export const dynamic = "force-dynamic";
const PER_PAGE = 18;

export async function generateMetadata({ params }) {
  const { lang, slug } = await params;
  const category = categoryFromSlug(slug);
  if (!category) return { title: "Not found" };
  return {
    title: category === "Articles" ? "Articles" : `${category} news`,
    description: category === "Articles" ? `Latest articles from ${settings.siteName}.` : `Latest ${category} news from ${settings.siteName}.`,
    alternates: alternatesFor(lang, `/category/${slugify(category)}`),
  };
}

export default async function CategoryPage({ params, searchParams }) {
  const { lang, slug } = await params;
  await initLang(lang);
  const category = categoryFromSlug(slug);
  if (!category) notFound();
  const page = Math.max(1, Number((await searchParams).page) || 1);

  const stories = await site.listStories({ status: "approved", ...sectionFilter(category), limit: PER_PAGE + 1, offset: (page - 1) * PER_PAGE });
  const title = category === generalRegion ? tr(`All ${generalRegion}`) : category === "Articles" ? tr("Articles") : `${tr(category)} ${tr("news")}`; // not "Articles news"

  return (
    <PageShell current={category}>
      <SectionHead title={title} />
      <StoryGrid stories={stories.slice(0, PER_PAGE)} />
      {stories.length > PER_PAGE && (
        <div className="pager">
          <a href={`/category/${slugify(category)}?page=${page + 1}`}>{tr("Load more stories →")}</a>
        </div>
      )}
    </PageShell>
  );
}
