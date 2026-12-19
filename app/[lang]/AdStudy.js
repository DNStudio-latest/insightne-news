import { settings } from "../../lib/config.js";
import { href } from "../../lib/lang.js";

// A banner of study materials by other teachers on Testkart, linked with the owner's affiliate links.
// It sits under the Testkart advertisement on the front page and is always labelled "Advertisement" and "affiliate links".
// It shows only while settings.json has "studyResources": { "running": true }; the items come from the same block.
export default function AdStudy() {
  const block = settings.studyResources;
  if (block?.running !== true || !block.items?.length) return null;
  return (
    <aside className="ad-box" aria-label="Advertisement">
      <span className="ad-label">Advertisement · affiliate links</span>
      <h2 className="ad-title">Preparing for an exam? Study notes on Testkart</h2>
      <div className="ad-items">
        {block.items.slice(0, 3).map((item) => (
          <div className="ad-item" key={item.url}>
            <strong>{item.title}</strong>
            <span>{item.type} by {item.seller} · Rs {item.price}</span>
            <a className="ad-btn" href={item.url} target="_blank" rel="sponsored nofollow noopener">View on Testkart</a>
          </div>
        ))}
      </div>
      <p className="ad-text">
        We earn a reward if you buy through these links. <a href={href("/study-resources")}>More about these links</a>
      </p>
    </aside>
  );
}
