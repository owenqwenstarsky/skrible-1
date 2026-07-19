export const WORD_LIST = [
  'apple', 'banana', 'elephant', 'guitar', 'pizza', 'rocket', 'dragon', 'castle',
  'pirate', 'rainbow', 'octopus', 'penguin', 'bicycle', 'umbrella', 'butterfly',
  'volcano', 'sandwich', 'telescope', 'dinosaur', 'mermaid', 'wizard', 'robot',
  'spaceship', 'treasure', 'mountain', 'ocean', 'forest', 'desert', 'island',
  'bridge', 'lighthouse', 'skyscraper', 'subway', 'airplane', 'helicopter',
  'submarine', 'hotdog', 'icecream', 'pancake', 'spaghetti', 'hamburger',
  'donut', 'cookie', 'cupcake', 'popcorn', 'cheese', 'broccoli', 'carrot',
  'tomato', 'strawberry', 'watermelon', 'pineapple', 'coconut', 'avocado',
  'cat', 'dog', 'fish', 'bird', 'horse', 'cow', 'sheep', 'pig', 'chicken',
  'duck', 'frog', 'snake', 'lion', 'tiger', 'bear', 'wolf', 'fox', 'deer',
  'monkey', 'giraffe', 'zebra', 'kangaroo', 'dolphin', 'whale', 'shark',
  'eagle', 'owl', 'parrot', 'flamingo', 'peacock', 'spider', 'ant', 'bee',
  'book', 'pencil', 'scissors', 'clock', 'phone', 'computer', 'camera',
  'television', 'radio', 'lamp', 'chair', 'table', 'bed', 'pillow', 'blanket',
  'mirror', 'window', 'door', 'key', 'lock', 'backpack', 'suitcase', 'wallet',
  'glasses', 'hat', 'scarf', 'gloves', 'shoes', 'socks', 'shirt', 'pants',
  'dress', 'jacket', 'umbrella', 'watch', 'ring', 'necklace', 'bracelet',
  'soccer', 'basketball', 'tennis', 'baseball', 'golf', 'swimming', 'skiing',
  'surfing', 'skateboard', 'rollerblade', 'bowling', 'boxing', 'karate',
  'yoga', 'dance', 'singing', 'painting', 'drawing', 'sculpture', 'pottery',
  'music', 'piano', 'violin', 'drums', 'trumpet', 'flute', 'harmonica',
  'sun', 'moon', 'star', 'cloud', 'rain', 'snow', 'thunder', 'lightning',
  'tornado', 'hurricane', 'earthquake', 'fire', 'water', 'earth', 'wind',
  'flower', 'tree', 'grass', 'leaf', 'mushroom', 'cactus', 'rose', 'tulip',
  'sunflower', 'daisy', 'orchid', 'bamboo', 'palm', 'oak', 'pine',
  'doctor', 'teacher', 'firefighter', 'police', 'chef', 'pilot', 'astronaut',
  'scientist', 'artist', 'musician', 'actor', 'dancer', 'athlete', 'farmer',
  'superhero', 'vampire', 'zombie', 'ghost', 'monster', 'alien', 'ninja',
  'samurai', 'knight', 'king', 'queen', 'prince', 'princess', 'joker',
  'birthday', 'wedding', 'party', 'circus', 'carnival', 'parade', 'festival',
  'christmas', 'halloween', 'easter', 'thanksgiving', 'valentine',
  'smile', 'laugh', 'cry', 'angry', 'scared', 'surprised', 'confused',
  'sleep', 'dream', 'nightmare', 'yawn', 'sneeze', 'cough', 'hiccup',
  'balloon', 'confetti', 'firework', 'candle', 'gift', 'trophy', 'medal',
  'flag', 'map', 'compass', 'anchor', 'sailboat', 'canoe', 'kayak',
  'tent', 'campfire', 'flashlight', 'binoculars', 'backpack', 'thermos',
  'toothbrush', 'toothpaste', 'soap', 'shampoo', 'towel', 'sponge',
  'hammer', 'screwdriver', 'wrench', 'nail', 'screw', 'drill', 'saw',
  'ladder', 'rope', 'chain', 'wheel', 'engine', 'battery', 'magnet',
  'microscope', 'thermometer', 'stethoscope', 'bandage', 'syringe',
  'ambulance', 'hospital', 'school', 'library', 'museum', 'zoo', 'park',
  'beach', 'pool', 'stadium', 'theater', 'cinema', 'restaurant', 'cafe',
  'bakery', 'supermarket', 'pharmacy', 'bank', 'postoffice', 'airport',
  'train', 'bus', 'taxi', 'motorcycle', 'scooter', 'truck', 'tractor',
];

export function pickRandomWords(count: number, exclude: Set<string> = new Set()): string[] {
  const available = WORD_LIST.filter((w) => !exclude.has(w.toLowerCase()));
  const pool = available.length >= count ? available : WORD_LIST;
  const shuffled = [...pool].sort(() => Math.random() - 0.5);
  return shuffled.slice(0, count);
}

export function normalizeGuess(text: string): string {
  return text.trim().toLowerCase().replace(/[^a-z0-9\s]/g, '');
}

export function isCloseGuess(guess: string, word: string): boolean {
  const g = normalizeGuess(guess);
  const w = normalizeGuess(word);
  if (g === w) return false;
  if (Math.abs(g.length - w.length) > 2) return false;
  // Simple Levenshtein distance <= 1 for words longer than 3
  if (w.length <= 3) return false;
  return levenshtein(g, w) === 1;
}

function levenshtein(a: string, b: string): number {
  const dp: number[][] = Array.from({ length: a.length + 1 }, () =>
    Array(b.length + 1).fill(0),
  );
  for (let i = 0; i <= a.length; i++) dp[i][0] = i;
  for (let j = 0; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost,
      );
    }
  }
  return dp[a.length][b.length];
}

export function buildHint(word: string, revealed: Set<number>): string {
  return word
    .split('')
    .map((ch, i) => {
      if (ch === ' ') return ' ';
      if (revealed.has(i)) return ch.toUpperCase();
      return '_';
    })
    .join(' ');
}
