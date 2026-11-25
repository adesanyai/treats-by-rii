// EDIT PRODUCTS HERE. Add a photo at images/<id>.jpg to show it (falls back to the emoji).
// P(id, category, emoji, name, description, "what the customer picks", [[variant, price], ...])
const P = (id, cat, emoji, name, desc, pick, v) => ({ id, cat, emoji, name, desc, pick, variants: v.map(([name, price]) => ({ name, price })) });
const PRODUCTS = [
  P('banana-loaf', 'Cake Loaves', '🍞', 'Banana Loaf', 'Moist, buttery, studded with ripe banana.', 'flavour', [['Classic', 6500], ['Chocolate chip', 7500], ['Walnut', 8000]]),
  P('lemon-loaf', 'Cake Loaves', '🍋', 'Lemon Drizzle Loaf', 'Zesty sponge with a crisp sugar glaze.', 'size', [['Mini', 4500], ['Regular', 7000], ['Large', 10000]]),
  P('red-velvet-loaf', 'Cake Loaves', '❤️', 'Red Velvet Loaf', 'Cream-cheese frosting on a soft red crumb.', 'size', [['Mini', 5000], ['Regular', 8000], ['Large', 11500]]),
  P('icecream-cake', 'Ice-Cream Cakes', '🍨', 'Ice-Cream Cake', 'Layers of sponge and hand-churned ice cream.', 'flavour', [['Vanilla Bean', 18000], ['Chocolate Fudge', 19000], ['Strawberry Swirl', 19000], ['Mango Passion', 20000], ['Cookies & Cream', 20000], ['Coconut Pineapple', 20000]]),
  P('icecream-cupcakes', 'Ice-Cream Cakes', '🧁', 'Ice-Cream Cupcakes (6)', 'Six individual frozen cupcakes, ready to serve.', 'flavour', [['Vanilla', 9000], ['Chocolate', 9500], ['Strawberry', 9500]]),
  P('milkshake', 'Milkshakes', '🥤', 'Thick Milkshake', 'Blended to order with real ice cream.', 'flavour', [['Vanilla', 3500], ['Chocolate', 4000], ['Strawberry', 4000], ['Oreo', 4500], ['Banana Caramel', 4500]]),
  P('mocktail-glass', 'Mocktails', '🍹', 'Mocktail', 'Fresh fruit, mint and sparkle, no alcohol.', 'flavour', [['Virgin Mojito', 3000], ['Pineapple Punch', 3000], ['Strawberry Lemonade', 3500], ['Chapman', 3500]]),
  P('mocktail-jug', 'Mocktails', '🫙', 'Mocktail Jug (1.5L)', 'Great for small gatherings.', 'flavour', [['Chapman', 12000], ['Pineapple Punch', 11000], ['Virgin Mojito', 11500]]),
  P('cocktail-glass', 'Cocktails', '🍸', 'Cocktail', 'Mixed with a proper pour. 18+ only.', 'flavour', [['Mojito', 5000], ['Piña Colada', 5500], ['Margarita', 5500], ['Sex on the Beach', 6000]]),
  P('cocktail-pitcher', 'Cocktails', '🥂', 'Cocktail Pitcher (1.5L)', 'Serves 6 to 8 guests. 18+ only.', 'flavour', [['Mojito', 20000], ['Piña Colada', 22000], ['Margarita', 22000]]),
  P('small-chops', 'Small Chops', '🍢', 'Small Chops Box', 'Crispy, hot and packed for sharing.', 'pack', [['Classic Mix (20 pcs)', 8000], ['Party Mix (50 pcs)', 18000], ['Premium Mix (100 pcs)', 34000]]),
  P('puff-puff', 'Small Chops', '🥟', 'Puff-Puff & Rolls', 'Golden puff-puff beside crunchy spring rolls.', 'pack', [['Puff-Puff (30 pcs)', 4500], ['Spring Rolls (20 pcs)', 6500], ['Samosa (20 pcs)', 6500]])
];
