/** Curated space & science quotes (verified wording + attribution; well-known misattributions deliberately left out). */
export type Quote = { text: string; by: string; src?: string };

export const QUOTES: Quote[] = [
  { text: "The cosmos is within us. We are made of star-stuff. We are a way for the universe to know itself.", by: "Carl Sagan", src: "Cosmos, 1980" },
  { text: "Extraordinary claims require extraordinary evidence.", by: "Carl Sagan", src: "Cosmos, 1980" },
  { text: "If you wish to make an apple pie from scratch, you must first invent the universe.", by: "Carl Sagan", src: "Cosmos, 1980" },
  { text: "Look again at that dot. That's here. That's home. That's us.", by: "Carl Sagan", src: "Pale Blue Dot, 1994" },
  { text: "Science is a way of thinking much more than it is a body of knowledge.", by: "Carl Sagan" },
  { text: "Imagination will often carry us to worlds that never were. But without it we go nowhere.", by: "Carl Sagan", src: "Cosmos, 1980" },
  { text: "For small creatures such as we the vastness is bearable only through love.", by: "Carl Sagan", src: "Contact, 1985" },
  { text: "The eternal mystery of the world is its comprehensibility.", by: "Albert Einstein", src: "Physics and Reality, 1936" },
  { text: "Imagination is more important than knowledge.", by: "Albert Einstein", src: "1929 interview" },
  { text: "The most beautiful thing we can experience is the mysterious. It is the source of all true art and science.", by: "Albert Einstein", src: "The World As I See It" },
  { text: "The important thing is not to stop questioning. Curiosity has its own reason for existing.", by: "Albert Einstein", src: "LIFE, 1955" },
  { text: "I have no special talents. I am only passionately curious.", by: "Albert Einstein", src: "letter to Carl Seelig, 1952" },
  { text: "Philosophy is written in this grand book, the universe, which stands continually open to our gaze.", by: "Galileo Galilei", src: "The Assayer, 1623" },
  { text: "Let us create vessels and sails adjusted to the heavenly ether, and there will be plenty of people unafraid of the empty wastes.", by: "Johannes Kepler", src: "letter to Galileo, 1610" },
  { text: "If I have seen further it is by standing on the shoulders of Giants.", by: "Isaac Newton", src: "letter to Robert Hooke, 1675" },
  { text: "I seem to have been only like a boy playing on the sea-shore, whilst the great ocean of truth lay all undiscovered before me.", by: "Isaac Newton" },
  { text: "Nature is pleased with simplicity, and affects not the pomp of superfluous causes.", by: "Isaac Newton", src: "Principia" },
  { text: "Earth is the cradle of humanity, but one cannot live in the cradle forever.", by: "Konstantin Tsiolkovsky", src: "letter, 1911" },
  { text: "Remember to look up at the stars and not down at your feet.", by: "Stephen Hawking" },
  { text: "We are just an advanced breed of monkeys on a minor planet of a very average star. But we can understand the Universe.", by: "Stephen Hawking", src: "Der Spiegel, 1988" },
  { text: "Nature uses only the longest threads to weave her patterns.", by: "Richard Feynman", src: "The Character of Physical Law" },
  { text: "The first principle is that you must not fool yourself — and you are the easiest person to fool.", by: "Richard Feynman", src: "Caltech, 1974" },
  { text: "What I cannot create, I do not understand.", by: "Richard Feynman", src: "blackboard, 1988" },
  { text: "Nature isn't classical, dammit, and if you want to make a simulation of nature, you'd better make it quantum mechanical.", by: "Richard Feynman", src: "1981" },
  { text: "For a successful technology, reality must take precedence over public relations, for nature cannot be fooled.", by: "Richard Feynman", src: "Challenger report, 1986" },
  { text: "In the middle of all sits the Sun enthroned.", by: "Nicolaus Copernicus", src: "De revolutionibus, 1543" },
  { text: "Mathematics is written for mathematicians.", by: "Nicolaus Copernicus", src: "De revolutionibus, 1543" },
  { text: "Equipped with his five senses, man explores the universe around him and calls the adventure Science.", by: "Edwin Hubble", src: "The Nature of Science, 1954" },
  { text: "That's one small step for a man, one giant leap for mankind.", by: "Neil Armstrong", src: "Apollo 11, 1969" },
  { text: "Poyekhali! — Let's go!", by: "Yuri Gagarin", src: "Vostok 1, 1961" },
  { text: "Magnificent desolation.", by: "Buzz Aldrin", src: "Apollo 11, 1969" },
  { text: "Nothing in life is to be feared, it is only to be understood.", by: "Marie Curie" },
  { text: "One never notices what has been done; one can only see what remains to be done.", by: "Marie Curie", src: "letter, 1894" },
  { text: "It is difficult to say what is impossible, for the dream of yesterday is the hope of today and the reality of tomorrow.", by: "Robert H. Goddard", src: "1904" },
  { text: "Any sufficiently advanced technology is indistinguishable from magic.", by: "Arthur C. Clarke", src: "Profiles of the Future" },
  { text: "The only way of discovering the limits of the possible is to venture a little way past them into the impossible.", by: "Arthur C. Clarke", src: "Profiles of the Future" },
  { text: "When I trace at my pleasure the windings to and fro of the heavenly bodies, I no longer touch earth with my feet.", by: "Claudius Ptolemy", src: "Almagest epigram" },
  { text: "Astronomy compels the soul to look upwards and leads us from this world to another.", by: "Plato", src: "The Republic" },
  { text: "Two things fill the mind with ever new and increasing admiration and awe: the starry heavens above me and the moral law within me.", by: "Immanuel Kant", src: "Critique of Practical Reason" },
  { text: "There is grandeur in this view of life.", by: "Charles Darwin", src: "On the Origin of Species" },
  { text: "Science cannot solve the ultimate mystery of nature, because we ourselves are part of the mystery that we are trying to solve.", by: "Max Planck", src: "Where Is Science Going?, 1932" },
  { text: "How wonderful that we have met with a paradox. Now we have some hope of making progress.", by: "Niels Bohr" },
  { text: "What we observe is not nature itself, but nature exposed to our method of questioning.", by: "Werner Heisenberg", src: "Physics and Philosophy" },
  { text: "Science progresses best when observations force us to alter our preconceptions.", by: "Vera Rubin" },
  { text: "Don't let anyone rob you of your imagination, your creativity, or your curiosity.", by: "Mae Jemison" },
  { text: "The reward of the young scientist is the emotional thrill of being the first person in the history of the world to see something or to understand something.", by: "Cecilia Payne-Gaposchkin" },
  { text: "Space isn't remote at all. It's only an hour's drive away if your car could go straight upwards.", by: "Fred Hoyle", src: "The Observer, 1979" },
  { text: "Research is what I'm doing when I don't know what I'm doing.", by: "Wernher von Braun", src: "1957" },
  { text: "We choose to go to the Moon in this decade and do the other things, not because they are easy, but because they are hard.", by: "John F. Kennedy", src: "Rice University, 1962" },
  { text: "I have looked further into space than ever human being did before me.", by: "William Herschel", src: "1813" },
  { text: "Give me a place to stand, and I shall move the Earth.", by: "Archimedes" },
  { text: "Let me not seem to have lived in vain.", by: "Tycho Brahe", src: "1601" },
  { text: "The Analytical Engine weaves algebraical patterns just as the Jacquard loom weaves flowers and leaves.", by: "Ada Lovelace", src: "Notes, 1843" },
  { text: "A collection of facts is no more a science than a heap of stones is a house.", by: "Henri Poincaré", src: "Science and Hypothesis" },
  { text: "Nothing is too wonderful to be true, if it be consistent with the laws of nature.", by: "Michael Faraday", src: "1849" },
  { text: "The eternal silence of these infinite spaces frightens me.", by: "Blaise Pascal", src: "Pensées" },
];

/** ISO-8601 week (UTC): weeks start Monday; week 1 contains the year's first Thursday. */
export function isoWeek(d: Date = new Date()): { year: number; week: number } {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const y0 = Date.UTC(t.getUTCFullYear(), 0, 1);
  return { year: t.getUTCFullYear(), week: Math.ceil(((t.getTime() - y0) / 86400000 + 1) / 7) };
}

/** Same quote for everyone all week; changes at Monday 00:00 UTC. */
export function weeklyQuote(d: Date = new Date()): Quote {
  const { year, week } = isoWeek(d);
  return QUOTES[(year * 53 + week) % QUOTES.length];
}
