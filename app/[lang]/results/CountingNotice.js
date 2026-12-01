// Shown on the news page before counting starts, and while counting has begun but no figures have arrived yet.
// It goes away by itself once the live panel has figures to show (see liveCounting in app/[lang]/page.js).
export default function CountingNotice({ title, from, starting }) {
  const when = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "long", year: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(from));
  return (
    <section className="rb rb-notice" aria-label="Counting">
      <span className="rb-badge">
        <span className="rb-dot" />
        {starting ? "COUNTING STARTING" : "COUNTING SOON"}
      </span>
      <h2>{title}</h2>
      <p className="rb-sub">
        {starting ? "Counting has begun. Live figures will appear here as soon as the first update comes in." : `Counting starts at ${when} IST. Live updates will appear here.`}
      </p>
    </section>
  );
}
