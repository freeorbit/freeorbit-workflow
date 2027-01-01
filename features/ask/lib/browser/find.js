// The search of a settings page, apart from the page so the kit's tests run it too: which of its entries a person's
// words mean, the likeliest first. Every entry is words already on the page, and the words people use instead.
window.wfAskFind = (() => {
  const SMALL = new Set("a an the to of for in on is are do does how i we my our can who what which when where change set setting settings add new use make with and or be it".split(" "));
  const split = (text) => String(text ?? "").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  /** A word without its ending, so "reviews" finds a review. Kept, since every word of every setting is asked for at each key. */
  const stems = new Map();
  const stem = (word) => stems.get(word) ?? stems.set(word, unended(word)).get(word);
  const unended = (word) => (word.length > 4 ? word.replace(/ies$/, "y").replace(/(?<=s|x|z|ch|sh)es$/, "").replace(/(?:(?<!s)s|ing|ed)$/, "") : word.length > 3 ? word.replace(/s$/, "") : word);
  /** How well a word is in a list of words: 1 whole, less where it starts one, 0 for none, and never for one inside another. */
  const inList = (words, word) => words.reduce((best, each) => (each === word || stem(each) === stem(word) ? 1 : word.length > 2 && each.startsWith(word) ? Math.max(best, 0.7) : best), 0);
  const WEIGHTS = { label: 12, key: 5, help: 3, options: 2, place: 2, value: 2 };

  /** The entries made ready: each { id, label, key, help, options, place, value, less }, `less` for one that is less likely meant; and `also`, each { words, ids }, what people call them. */
  function indexOf(entries, also) {
    const parts = entries.map((entry) => ({ entry, words: Object.fromEntries(Object.keys(WEIGHTS).map((part) => [part, split(entry[part])])) }));
    return { parts, also: also.map(({ words, ids }) => ({ words: split(words), ids })) };
  }
  /** The entries a text means, as ids, the likeliest first: those that have every word, else those that have some. */
  function find({ parts, also }, text) {
    const typed = split(text);
    const telling = typed.filter((word) => !SMALL.has(word));
    const words = telling.length ? telling : typed;
    if (!words.length) return [];
    const plain = text.trim().toLowerCase();
    const scored = parts.map(({ entry, words: own }, order) => {
      let sum = 0;
      let held = 0;
      for (const word of words) {
        let score = Object.entries(WEIGHTS).reduce((total, [part, weight]) => total + weight * inList(own[part], word), 0);
        const named = also.find((each) => each.ids.includes(entry.id) && each.words.some((one) => one === word || stem(one) === stem(word) || (word.length > 3 && one.startsWith(word))));
        if (named) score += Math.max(26 - 3 * named.ids.indexOf(entry.id), 8);
        if (score) held += 1;
        sum += score;
      }
      // The very words of its name, from the start of one.
      if (` ${split(entry.label).join(" ")}`.includes(` ${typed.join(" ")}`)) sum += 20;
      if (entry.key.toLowerCase() === plain) sum += 100;
      return { id: entry.id, sum: sum * (entry.less ? 0.7 : 1), held, order };
    }).filter(({ sum }) => sum > 0);
    // A number is a value to set, such as 50 GB, which no setting needs to hold.
    const asked = words.filter((word) => !/^\d+$/.test(word)).length || words.length;
    const whole = scored.filter(({ held }) => held >= asked);
    return (whole.length ? whole : scored).sort((a, b) => b.sum - a.sum || a.order - b.order).map(({ id }) => id);
  }
  return { indexOf, find };
})();
