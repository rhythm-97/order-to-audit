const express = require('express');
const session = require('express-session');
const path = require('path');

require('./db/db'); // tables create aagum
const { SESSION_SECRET } = require('./config');
const invoiceRoutes = require('./routes/invoices');
const reportRoutes = require('./routes/reports');
const { requireRole } = require('./middleware/auth');
const authRoutes = require('./routes/auth');
const orderRoutes = require('./routes/orders');
const adminRoutes = require('./routes/admin');
const productionRoutes = require('./routes/production');
const stockRoutes = require('./routes/stock');
const dashboardRoutes = require('./routes/dashboard');


const app = express();
app.set('trust proxy', 1); 
app.use(express.json());

app.use(
  session({
    secret: process.env.SESSION_SECRET || 'dev-secret-change-me',
    secret: SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,            // JavaScript-aala cookie padikka mudiyaadhu
      sameSite: 'lax',           // CSRF-a konjam thadukkum
      secure: process.env.COOKIE_SECURE === 'true', // hosted HTTPS-la mattum true
      maxAge: 8 * 60 * 60 * 1000 // 8 hours
    },
  })
);

app.use('/api', authRoutes);
app.use('/api', orderRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/production', productionRoutes);
app.use('/api/stock', stockRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use(invoiceRoutes);
app.use('/api/reports', reportRoutes);
// Role test: admin-ku mattum
app.get('/api/admin-only', requireRole('admin'), (req, res) => {
  res.json({ message: 'Only admin can see this', user: req.session.user });
});

app.use(express.static(path.join(__dirname, '..', 'public')));

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Server running: http://localhost:${PORT}`);
});