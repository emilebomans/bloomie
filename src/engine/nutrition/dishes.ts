// Sprint 18: dishes you can order out in Belgium or London, with rough
// macros for a typical portion and a typical price. Estimates, not menus:
// portions vary a lot, and the real price is on the restaurant's page.

export type Meal = "lunch" | "dinner";
export type Dish = {
  key: string;
  name: string;
  /** Words for searching restaurants and delivery apps. */
  search: string;
  cuisine: string;
  meals: Meal[];
  /** Typical price, €. */
  price: number;
  carbs: number;
  protein: number;
  fat: number;
  /** Slow to digest: lots of fat, fibre, fried or very spicy. */
  heavy?: boolean;
  fibre?: boolean;
  contains?: Avoid[];
};
export type Avoid = "fish" | "meat" | "pork" | "dairy" | "gluten" | "spicy";
export const AVOID_LABEL: Record<Avoid, string> = { fish: "Fish and seafood", meat: "Meat", pork: "Pork", dairy: "Dairy", gluten: "Gluten", spicy: "Spicy food" };

export const DISHES: Dish[] = [
  { key: "poke_salmon", name: "Poke bowl with salmon and rice", search: "poke bowl", cuisine: "Poke", meals: ["lunch", "dinner"], price: 14, carbs: 85, protein: 32, fat: 18, contains: ["fish"] },
  { key: "poke_chicken", name: "Poke bowl with chicken and rice", search: "poke bowl", cuisine: "Poke", meals: ["lunch", "dinner"], price: 13, carbs: 85, protein: 35, fat: 14, contains: ["meat"] },
  { key: "sushi_set", name: "Sushi set (12 pieces, nigiri and maki)", search: "sushi", cuisine: "Japanese", meals: ["lunch", "dinner"], price: 16, carbs: 90, protein: 28, fat: 10, contains: ["fish"] },
  { key: "teriyaki_rice", name: "Chicken teriyaki with rice", search: "teriyaki chicken", cuisine: "Japanese", meals: ["lunch", "dinner"], price: 14, carbs: 100, protein: 38, fat: 14, contains: ["meat", "gluten"] },
  { key: "ramen", name: "Chicken or tonkotsu ramen", search: "ramen", cuisine: "Japanese", meals: ["lunch", "dinner"], price: 16, carbs: 80, protein: 30, fat: 28, contains: ["meat", "gluten", "pork"] },
  { key: "pho", name: "Pho with beef or chicken", search: "pho", cuisine: "Vietnamese", meals: ["lunch", "dinner"], price: 14, carbs: 70, protein: 30, fat: 8, contains: ["meat"] },
  { key: "banh_mi", name: "Banh mi with chicken", search: "banh mi", cuisine: "Vietnamese", meals: ["lunch"], price: 9, carbs: 60, protein: 25, fat: 14, contains: ["meat", "gluten"] },
  { key: "bibimbap", name: "Bibimbap with beef and egg", search: "bibimbap korean", cuisine: "Korean", meals: ["lunch", "dinner"], price: 15, carbs: 90, protein: 30, fat: 18, contains: ["meat", "spicy"] },
  { key: "thai_green", name: "Thai green curry with chicken and rice", search: "thai curry", cuisine: "Thai", meals: ["lunch", "dinner"], price: 15, carbs: 85, protein: 30, fat: 30, heavy: true, contains: ["meat", "spicy"] },
  { key: "pad_thai", name: "Pad thai with chicken", search: "pad thai", cuisine: "Thai", meals: ["lunch", "dinner"], price: 14, carbs: 95, protein: 28, fat: 22, contains: ["meat"] },
  { key: "burrito_bowl", name: "Burrito bowl with chicken, rice and beans", search: "burrito bowl", cuisine: "Mexican", meals: ["lunch", "dinner"], price: 12, carbs: 95, protein: 40, fat: 20, fibre: true, contains: ["meat"] },
  { key: "burrito", name: "Chicken burrito", search: "burrito", cuisine: "Mexican", meals: ["lunch", "dinner"], price: 11, carbs: 110, protein: 40, fat: 28, fibre: true, contains: ["meat", "gluten", "dairy"] },
  { key: "shawarma_plate", name: "Chicken shawarma plate with rice and salad", search: "shawarma", cuisine: "Lebanese", meals: ["lunch", "dinner"], price: 14, carbs: 80, protein: 40, fat: 24, contains: ["meat"] },
  { key: "falafel_wrap", name: "Falafel wrap with hummus", search: "falafel", cuisine: "Lebanese", meals: ["lunch"], price: 9, carbs: 75, protein: 16, fat: 25, fibre: true, contains: ["gluten"] },
  { key: "kebab_fries", name: "Kebab with fries", search: "kebab", cuisine: "Turkish", meals: ["lunch", "dinner"], price: 11, carbs: 110, protein: 35, fat: 45, heavy: true, contains: ["meat", "gluten"] },
  { key: "pasta_bolognese", name: "Pasta bolognese", search: "pasta italian", cuisine: "Italian", meals: ["lunch", "dinner"], price: 15, carbs: 110, protein: 32, fat: 20, contains: ["meat", "gluten"] },
  { key: "pasta_pomodoro_chicken", name: "Pasta pomodoro with grilled chicken", search: "pasta italian", cuisine: "Italian", meals: ["lunch", "dinner"], price: 16, carbs: 105, protein: 38, fat: 14, contains: ["meat", "gluten"] },
  { key: "pizza_margherita", name: "Pizza margherita", search: "pizza", cuisine: "Italian", meals: ["dinner"], price: 13, carbs: 120, protein: 35, fat: 32, contains: ["gluten", "dairy"] },
  { key: "risotto", name: "Risotto with chicken or mushrooms", search: "risotto", cuisine: "Italian", meals: ["dinner"], price: 19, carbs: 95, protein: 22, fat: 24, contains: ["dairy"] },
  { key: "gnocchi", name: "Gnocchi with tomato and mozzarella", search: "gnocchi", cuisine: "Italian", meals: ["dinner"], price: 16, carbs: 110, protein: 18, fat: 20, contains: ["gluten", "dairy"] },
  { key: "tikka_rice", name: "Chicken tikka with rice", search: "indian restaurant", cuisine: "Indian", meals: ["lunch", "dinner"], price: 16, carbs: 90, protein: 38, fat: 22, contains: ["meat", "dairy"] },
  { key: "korma_naan", name: "Chicken korma with rice and naan", search: "indian restaurant", cuisine: "Indian", meals: ["dinner"], price: 20, carbs: 130, protein: 38, fat: 45, heavy: true, contains: ["meat", "dairy", "gluten"] },
  { key: "dal_rice", name: "Dal with rice", search: "indian restaurant", cuisine: "Indian", meals: ["lunch", "dinner"], price: 12, carbs: 100, protein: 20, fat: 12, fibre: true },
  { key: "burger_fries", name: "Burger and fries", search: "burger", cuisine: "Burgers", meals: ["lunch", "dinner"], price: 16, carbs: 95, protein: 35, fat: 50, heavy: true, contains: ["meat", "gluten", "dairy"] },
  { key: "steak_frites", name: "Steak frites", search: "brasserie steak frites", cuisine: "Brasserie", meals: ["dinner"], price: 26, carbs: 75, protein: 50, fat: 45, heavy: true, contains: ["meat"] },
  { key: "moules_frites", name: "Moules frites", search: "moules frites", cuisine: "Brasserie", meals: ["dinner"], price: 25, carbs: 75, protein: 40, fat: 35, heavy: true, contains: ["fish"] },
  { key: "fish_potatoes", name: "Grilled fish with potatoes and vegetables", search: "fish restaurant", cuisine: "Brasserie", meals: ["dinner"], price: 24, carbs: 60, protein: 40, fat: 15, contains: ["fish"] },
  { key: "chicken_caesar", name: "Chicken Caesar salad", search: "salad bar", cuisine: "Salads", meals: ["lunch"], price: 13, carbs: 20, protein: 38, fat: 30, contains: ["meat", "dairy", "gluten"] },
  { key: "grain_bowl", name: "Grain bowl with chicken, quinoa and roast veg", search: "healthy bowl", cuisine: "Salads", meals: ["lunch", "dinner"], price: 13, carbs: 70, protein: 35, fat: 16, fibre: true, contains: ["meat"] },
  { key: "club_sandwich", name: "Chicken club sandwich", search: "sandwich", cuisine: "Sandwiches", meals: ["lunch"], price: 9, carbs: 55, protein: 32, fat: 22, contains: ["meat", "gluten", "pork"] },
  { key: "bagel_salmon", name: "Bagel with smoked salmon and cream cheese", search: "bagel", cuisine: "Sandwiches", meals: ["lunch"], price: 9, carbs: 55, protein: 24, fat: 14, contains: ["fish", "gluten", "dairy"] },
  { key: "soup_bread", name: "Soup of the day with bread", search: "soup", cuisine: "Sandwiches", meals: ["lunch"], price: 8, carbs: 50, protein: 12, fat: 10, contains: ["gluten"] },
  { key: "jacket_potato", name: "Jacket potato with tuna or beans", search: "jacket potato", cuisine: "Sandwiches", meals: ["lunch"], price: 8, carbs: 75, protein: 25, fat: 10, contains: ["fish"] },
];

export const dishByKey = (k: string) => DISHES.find((d) => d.key === k) ?? null;
export const kcalOf = (d: Pick<Dish, "carbs" | "protein" | "fat">) => d.carbs * 4 + d.protein * 4 + d.fat * 9;
