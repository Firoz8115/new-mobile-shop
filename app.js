require('dotenv').config();

const express = require('express');
const { MongoClient, ObjectId } = require('mongodb');
const path = require('path');

const app = express();
const port = process.env.PORT || 3000;
const mongoUri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017';
const databaseName = process.env.MONGODB_DB || 'firoz_mobile_shop';

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const demoProducts = [
	{ name: 'iPhone 15 Pro', brand: 'Apple', price: 999, oldPrice: 1099, image: 'https://images.unsplash.com/photo-1696446701796-da61225697cc?auto=format&fit=crop&w=800&q=85', description: 'Titanium design, A17 Pro chip, and an exceptional camera system.', stock: 8, featured: true },
	{ name: 'Galaxy S24 Ultra', brand: 'Samsung', price: 899, oldPrice: 1199, image: 'https://images.unsplash.com/photo-1610945265064-0e34e5519bbf?auto=format&fit=crop&w=800&q=85', description: 'Built for the big moments with Galaxy AI and a pro-grade camera.', stock: 12, featured: true },
	{ name: 'Pixel 8 Pro', brand: 'Google', price: 699, oldPrice: 799, image: 'https://images.unsplash.com/photo-1598327105666-5b89351aff97?auto=format&fit=crop&w=800&q=85', description: 'Google Tensor G3, incredible photos, and pure Android.', stock: 6, featured: false },
	{ name: 'OnePlus 12', brand: 'OnePlus', price: 749, oldPrice: 849, image: 'https://images.unsplash.com/photo-1592899677977-9c10ca588bbd?auto=format&fit=crop&w=800&q=85', description: 'Fast, fluid performance with a brilliant 2K 120Hz display.', stock: 10, featured: true },
	{ name: 'Xperia 1 V', brand: 'Sony', price: 799, oldPrice: 999, image: 'https://images.unsplash.com/photo-1592750475338-74b7b21085ab?auto=format&fit=crop&w=800&q=85', description: 'Cinema-inspired screen and photography in your pocket.', stock: 4, featured: false },
	{ name: 'Nothing Phone (2)', brand: 'Nothing', price: 499, oldPrice: 599, image: 'https://images.unsplash.com/photo-1556656793-08538906a9f8?auto=format&fit=crop&w=800&q=85', description: 'Unique design, clean software, and Glyph interface.', stock: 15, featured: false }
];

let database;
let usingDemoData = false;

async function connectDatabase() {
	try {
		const client = new MongoClient(mongoUri, { serverSelectionTimeoutMS: 1500 });
		await client.connect();
		database = client.db(databaseName);
		const count = await database.collection('products').countDocuments();
		if (!count) await database.collection('products').insertMany(demoProducts.map((product) => ({ ...product, createdAt: new Date() })));
		console.log(`MongoDB connected: ${databaseName}`);
	} catch (error) {
		usingDemoData = true;
		demoProducts.forEach((product, index) => { product._id = `demo-${index + 1}`; });
		console.warn('MongoDB unavailable. Running with demo data until a database is configured.');
	}
}

function productsCollection() { return database.collection('products'); }
function ordersCollection() { return database.collection('orders'); }
function cleanProduct(product) { return { ...product, id: product._id?.toString() }; }

app.get('/api/health', (req, res) => res.json({ ok: true, database: usingDemoData ? 'demo' : 'mongodb' }));

app.get('/api/products', async (req, res) => {
	const search = String(req.query.search || '').trim();
	const brand = String(req.query.brand || '').trim();
	if (usingDemoData) {
		const products = demoProducts.filter((product) => (!search || `${product.name} ${product.brand}`.toLowerCase().includes(search.toLowerCase())) && (!brand || product.brand === brand));
		return res.json(products.map(cleanProduct));
	}
	const query = {};
	if (search) query.$or = [{ name: { $regex: search, $options: 'i' } }, { brand: { $regex: search, $options: 'i' } }];
	if (brand) query.brand = brand;
	res.json((await productsCollection().find(query).sort({ featured: -1, createdAt: -1 }).toArray()).map(cleanProduct));
});

app.post('/api/products', async (req, res) => {
	const product = { ...req.body, price: Number(req.body.price), oldPrice: Number(req.body.oldPrice || req.body.price), stock: Number(req.body.stock || 0), createdAt: new Date() };
	if (!product.name || !product.brand || !product.price || !product.image) return res.status(400).json({ error: 'Name, brand, price, and image are required.' });
	if (usingDemoData) { product._id = `demo-${Date.now()}`; demoProducts.unshift(product); return res.status(201).json(cleanProduct(product)); }
	const result = await productsCollection().insertOne(product);
	res.status(201).json(cleanProduct({ ...product, _id: result.insertedId }));
});

app.put('/api/products/:id', async (req, res) => {
	const updates = { ...req.body, price: Number(req.body.price), oldPrice: Number(req.body.oldPrice || req.body.price), stock: Number(req.body.stock || 0) };
	if (usingDemoData) {
		const product = demoProducts.find((item) => item._id === req.params.id);
		if (!product) return res.status(404).json({ error: 'Product not found.' });
		Object.assign(product, updates); return res.json(cleanProduct(product));
	}
	const result = await productsCollection().findOneAndUpdate({ _id: new ObjectId(req.params.id) }, { $set: updates }, { returnDocument: 'after' });
	if (!result) return res.status(404).json({ error: 'Product not found.' });
	res.json(cleanProduct(result));
});

app.delete('/api/products/:id', async (req, res) => {
	if (usingDemoData) {
		const index = demoProducts.findIndex((item) => item._id === req.params.id);
		if (index < 0) return res.status(404).json({ error: 'Product not found.' });
		demoProducts.splice(index, 1); return res.json({ ok: true });
	}
	const result = await productsCollection().deleteOne({ _id: new ObjectId(req.params.id) });
	res.json({ ok: result.deletedCount === 1 });
});

app.post('/api/orders', async (req, res) => {
	const { customer, items, total } = req.body;
	if (!customer?.name || !customer?.email || !customer?.address || !items?.length) return res.status(400).json({ error: 'Customer details and cart items are required.' });
	const order = { customer, items, total: Number(total), status: 'Received', createdAt: new Date() };
	if (usingDemoData) return res.status(201).json({ ...order, id: `order-${Date.now()}` });
	const result = await ordersCollection().insertOne(order);
	res.status(201).json({ ...order, id: result.insertedId.toString() });
});

app.get('/api/orders', async (req, res) => {
	if (usingDemoData) return res.json([]);
	res.json((await ordersCollection().find().sort({ createdAt: -1 }).toArray()).map((order) => ({ ...order, id: order._id.toString() })));
});

app.get('*', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

connectDatabase().then(() => app.listen(port, () => console.log(`Firoz Mobile Shop running at http://localhost:${port}`)));
