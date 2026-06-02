const menu = {
  cilantro: {
    name: 'Cilantro', emoji: '☕', location: 'Campus Center',
    categories: [
      { name: 'Hot Drinks', items: [
        { id: 'c1', name: 'Cappuccino',       price: 85,  emoji: '☕', available: true },
        { id: 'c2', name: 'Latte',            price: 95,  emoji: '🥛', available: true },
        { id: 'c3', name: 'Americano',        price: 75,  emoji: '🖤', available: true },
      ]},
      { name: 'Food', items: [
        { id: 'c4', name: 'Chicken Sandwich', price: 145, emoji: '🥪', available: true },
        { id: 'c5', name: 'Club Sandwich',    price: 165, emoji: '🥙', available: true },
        { id: 'c6', name: 'Caesar Salad',     price: 120, emoji: '🥗', available: true },
      ]},
      { name: 'Pastries', items: [
        { id: 'c7', name: 'Croissant',        price: 65,  emoji: '🥐', available: false },
      ]}
    ]
  },

  tbs: {
    name: 'TBS', emoji: '🥪', location: 'Prince Alwaleed Hall',
    categories: [
      { name: 'Sandwiches', items: [
        { id: 't1', name: 'Kofta Sandwich',   price: 75,  emoji: '🥩', available: true },
        { id: 't2', name: 'Falafel Sandwich', price: 55,  emoji: '🧆', available: true },
        { id: 't3', name: 'Hawawshi',         price: 85,  emoji: '🥙', available: true },
      ]},
      { name: 'Pastries', items: [
        { id: 't4', name: 'Cheese Pie',       price: 45,  emoji: '🧀', available: true },
        { id: 't5', name: 'Spinach Pie',      price: 40,  emoji: '🥬', available: true },
      ]}
    ]
  },

  butchers: {
    name: 'Butchers Burger', emoji: '🍔', location: 'Americana Food Court',
    categories: [
      { name: 'Burgers', items: [
        { id: 'b1', name: 'Classic Burger',   price: 135, emoji: '🍔', available: true },
        { id: 'b2', name: 'Double Smash',     price: 175, emoji: '🍔', available: true },
        { id: 'b3', name: 'Chicken Burger',   price: 125, emoji: '🍗', available: true },
      ]},
      { name: 'Sides', items: [
        { id: 'b4', name: 'Fries',            price: 45,  emoji: '🍟', available: true },
        { id: 'b5', name: 'Onion Rings',      price: 55,  emoji: '🧅', available: true },
      ]}
    ]
  }
};

module.exports = menu;
