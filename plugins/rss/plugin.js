// Articles from another site of the owner's, by its feed. Ichor finds the feed, and makes sure that the site is theirs.

async function posts({ account }) {
  const feed = await getFeed(account.server);
  return {
    items: feed.posts
      // Without a date it can't be told from an old one.
      .filter((post) => post.url && post.at)
      .map((post) => ({
        kind: post.title ? "article" : "note", id: post.url, url: post.url, at: post.at, title: post.title, html: post.html,
        // Only the start of it, or something that came from elsewhere itself: two sites that read each other would never stop.
        skip: post.isPart || post.isCopy,
      })),
  };
}

/** A feed only has the last few posts, so what isn't in it may still be there. Its own page tells. */
async function gone({ ids }) {
  const found = [];
  for (const id of ids) {
    try {
      await get(id);
    } catch (error) {
      if (error.missing) found.push(id);
      // A page isn't JSON, which is fine: it is there.
      else if (error.status !== 200) throw error;
    }
  }
  return found;
}
