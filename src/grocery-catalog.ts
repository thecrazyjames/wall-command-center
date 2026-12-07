export const groceryCatalog = {
  Produce: ['Bananas', 'Apples', 'Oranges', 'Grapes', 'Strawberries', 'Lemons', 'Lettuce', 'Tomatoes', 'Cucumbers', 'Carrots', 'Broccoli', 'Bell peppers', 'Potatoes', 'Onions'],
  Meat: ['Chicken breasts', 'Ground beef', 'Ground turkey', 'Bacon', 'Deli turkey', 'Pork chops', 'Sausage'],
  Dairy: ['Milk', 'Eggs', 'Butter', 'Cheddar cheese', 'Mozzarella', 'Yogurt', 'Sour cream', 'Cream cheese'],
  Condiments: ['Ketchup', 'Mustard', 'Mayonnaise', 'Ranch dressing', 'Hot sauce', 'Soy sauce', 'Barbecue sauce'],
  Bakery: ['Sandwich bread', 'Bagels', 'Hamburger buns', 'Tortillas', 'Dinner rolls'],
  Freezer: ['Frozen vegetables', 'Frozen fruit', 'Frozen pizza', 'Frozen fries', 'Ice cream', 'Chicken nuggets'],
  Alcohol: ['Beer', 'Wine', 'Hard seltzer'],
  Toiletries: ['Toilet paper', 'Toothpaste', 'Shampoo', 'Body wash', 'Deodorant'],
  'Cleaning Supplies': ['Dish soap', 'Laundry detergent', 'All-purpose cleaner', 'Paper towels', 'Trash bags'],
  Pharmacy: ['Bandages', 'Pain reliever', 'Allergy medicine', 'Thermometer'],
  Aisles: ['Rice', 'Pasta', 'Pasta sauce', 'Cereal', 'Oatmeal', 'Peanut butter', 'Canned beans', 'Coffee', 'Crackers', 'Olive oil', 'Canned tuna'],
} satisfies Record<string, string[]>

export type GroceryCategory = keyof typeof groceryCatalog
export type CatalogItem = { id: string; text: string; category?: GroceryCategory }
export type GroceryCatalogEntry = CatalogItem & { category: GroceryCategory }
export const groceryCategories = Object.keys(groceryCatalog) as GroceryCategory[]
export const groceryNameKey = (text: string) => text.trim().toLowerCase()
// Saved edits and deletions keep the ID of the original starter item.
const defaultCatalog = groceryCategories.flatMap(category =>
  groceryCatalog[category].map(text => ({ id: 'catalog-default:' + encodeURIComponent(groceryNameKey(text)), text, category })))
const categoryForName = new Map(defaultCatalog.map(({ text, category }) => [groceryNameKey(text), category]))
const aliases: Readonly<Record<string, GroceryCategory>> = {
  bread: 'Bakery', rolls: 'Bakery', 'chicken breast': 'Meat', chicken: 'Meat', steak: 'Meat',
  cheese: 'Dairy', cream: 'Dairy', egg: 'Dairy', 'salad greens': 'Produce', 'bell pepper': 'Produce', carrot: 'Produce',
  tomato: 'Produce', potato: 'Produce', apple: 'Produce', banana: 'Produce', 'frozen peas': 'Freezer',
  'hand soap': 'Toiletries', 'disinfecting wipes': 'Cleaning Supplies',
}
const measured = /^(?:\d+(?:[./]\d+)?\s+|[¼½¾⅓⅔]\s+)+(?:cups?\s+|pounds?\s+|lbs?\s+|(?:table|tea)spoons?\s+|tbsps?\s+|tsps?\s+|oz\s+|ounces?\s+|cartons?\s+|bags?\s+)?(?:of\s+)?/

export function isGroceryCategory(value: unknown): value is GroceryCategory {
  return typeof value === 'string' && Object.hasOwn(groceryCatalog, value)
}

export function groceryCategory(text: string): GroceryCategory {
  const name = groceryNameKey(text.split(',')[0]).replace(measured, '')
  return categoryForName.get(name) ?? (Object.hasOwn(aliases, name) ? aliases[name] : 'Aisles')
}

export function catalogItems(overrides: Iterable<readonly [string, CatalogItem | null]>): GroceryCatalogEntry[] {
  const items = new Map<string, GroceryCatalogEntry>(defaultCatalog.map(item => [item.id, item]))
  for (const [id, item] of overrides) {
    if (item === null) items.delete(id)
    else items.set(id, { id, text: item.text.trim(), category: item.category ?? groceryCategory(item.text) })
  }
  return [...items.values()]
}
