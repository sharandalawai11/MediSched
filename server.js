const express = require('express');
const path = require('path');
const bodyParser = require('body-parser');
const sqlite3 = require('sqlite3').verbose();
const stripe = require('stripe')('your-stripe-secret-key');
const nodemailer = require('nodemailer');

const app = express();
const port = 3001;
// Configure Nodemailer (use your email credentials)
const transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: {
        user: 'sharandalawai153@gmail.com', // 🔹 replace with your Gmail
        pass: 'kvmwidzxbnoibkgk'     // 🔹 use app password (not your main Gmail password)
    }
});

const db = new sqlite3.Database('./dbconn.db', (err) => {
    if (err) {
        console.error('Error opening database:', err);
    } else {
        console.log('Connected to SQLite database: dbconn.db');
    }
});

app.use(bodyParser.urlencoded({ extended: false }));
app.use(bodyParser.json());
app.use(express.static(path.join(__dirname, 'public')));

let currentUserId = null;

// Basic routes
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
});

app.get('/login', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'login.html'));
});

app.get('/register', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'register.html'));
});

app.get('/dashboard', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'dashboard.html'));
});

app.get('/appointment', (req, res) => {
    res.sendFile(path.join(__dirname, 'public','appointment.html'));
});
app.get('/get-current-user-id', (req, res) => {
    if (!currentUserId) {
        return res.json({ error: 'User not logged in' });
    }
    res.json({ id: currentUserId });
});

app.get('/doctor-login', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'doctor-login.html'));
});

// Serve Doctor Dashboard
app.get('/doctor-dashboard', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'doctor-dashboard.html'));
});

// Doctor login verification
app.post('/api/doctor-login', (req, res) => {
  const { name, hospitalId } = req.body;

  db.get(`SELECT * FROM Doctor WHERE name = ? AND Workat = ?`, [name, hospitalId], (err, row) => {
    if (err) {
      console.error(err);
      return res.status(500).json({ success: false, message: 'Database error' });
    }
    if (row) {
      res.json({ success: true });
    } else {
      res.json({ success: false, message: 'Doctor not found for given hospital ID' });
    }
  });
});

// Fetch all appointments for a hospital
app.get('/api/appointments-by-hospital/:hid', (req, res) => {
  const hospitalId = req.params.hid;
  const query = `
    SELECT a.*, d.name as doctor_name
    FROM appointments a
    LEFT JOIN Doctor d ON a.dno = d.Dno
    WHERE a.hid = ?;
  `;
  db.all(query, [hospitalId], (err, rows) => {
    if (err) {
      console.error(err);
      return res.status(500).json({ error: 'Database error' });
    }
    res.json(rows);
  });
});

app.get('/hospitals', (req, res) => {
    db.all('SELECT * FROM Hospital', [], (err, rows) => {
        if (err) {
            console.error('Database error:', err);
            return res.status(500).json({ error: 'Database error' });
        }
        res.json(rows);
    });
});

// User authentication routes
app.get('/get-username', (req, res) => {
    if (!currentUserId) {
        return res.json({ username: 'Guest' });
    }
    
    db.get('SELECT username FROM users WHERE id = ?', [currentUserId], (err, row) => {
        if (err) {
            res.status(500).json({ error: 'Internal Server Error' });
        } else if (row) {
            res.json({ username: row.username });
        } else {
            res.json({ username: 'Guest' });
        }
    });
});

app.post('/login', (req, res) => {
    const { username, password } = req.body;
    
    db.get('SELECT * FROM users WHERE username = ? AND password = ?', [username, password], (err, row) => {
        if (err) {
            res.status(500).send('Internal Server Error');
        } else if (row) {
            currentUserId = row.id;
            res.redirect('/dashboard');
        } else {
            res.send('Invalid username or password');
        }
    });
});

app.post('/signup', (req, res) => {
    const { username, email, phone, addhar, password, confirmPassword } = req.body;

    if (password !== confirmPassword) {
        return res.send('Passwords do not match');
    }

    db.run('INSERT INTO users (username, email, phone, addhar, password) VALUES (?, ?, ?, ?, ?)',
        [username, email, phone, addhar, password],
        function(err) {
            if (err) {
                console.error('Error inserting user:', err);
                return res.send('Error registering user');
            }
            res.send(`User ${username} registered successfully!`);
        });
});

// Doctor and department routes
app.get('/departments', (req, res) => {
    db.all('SELECT * FROM HosDept', [], (err, departments) => {
        if (err) {
            return res.status(500).json({ error: 'Database error' });
        }
        res.json(departments);
    });
});

app.get('/doctors-by-department/:departmentId', (req, res) => {
    const departmentId = req.params.departmentId;
    
    
    const query = `
        SELECT * FROM Doctor 
        WHERE Workin = ?
    `;
    db.all(query, [departmentId], (err, doctors) => {
        if (err) {
            console.error('Database error:', err);
            return res.status(500).json({ error: 'Database error' });
        }
        res.json(doctors);
    });
});

app.get('/doctor/:id', (req, res) => {
    const doctorId = req.params.id;
    
    const query = `
        SELECT Doctor.*, HosDept.Department 
        FROM Doctor 
        JOIN HosDept ON Doctor.Workin = HosDept.id 
        WHERE Doctor.Dno = ?
    `;
    
    db.get(query, [doctorId], (err, doctor) => {
        if (err) {
            return res.status(500).json({ error: 'Database error' });
        }
        if (!doctor) {
            return res.status(404).json({ error: 'Doctor not found' });
        }
        res.json(doctor);
    });
});

app.post('/submit-appointment', (req, res) => {
    const {
        opid, pid, hid, did, dno, symptoms,
        app_date_time, phno, email
    } = req.body;

    // Validate required fields
    if (!opid || !pid || !hid || !did || !dno || !symptoms || !app_date_time || !phno || !email) {
        return res.status(400).json({
            success: false,
            message: 'All fields are required.'
        });
    }
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
        return res.status(400).json({
            success: false,
            message: 'Invalid email format'
        });
    }

    // Validate phone number format
    const phoneRegex = /^\d{10}$/;
    if (!phoneRegex.test(phno)) {
        return res.status(400).json({
            success: false,
            message: 'Invalid phone number format'
        });
    }

    const query = `
        INSERT INTO appointments (
            opid, pid, hid, did, dno, symptoms,
            app_date_time, phno, email
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `;

    db.run(query, 
        [opid, pid, hid, did, dno, symptoms, app_date_time, phno, email],
        function(err) {
            if (err) {
                console.error('Error inserting appointment:', err);
                return res.status(500).json({
                    success: false,
                    message: 'Error submitting appointment'
                });
            }

            res.json({
                success: true,
                message: 'Appointment submitted successfully!'
            });
        }
    );
});

app.get('/beds', (req, res) => {
    console.log('added')
    res.sendFile(path.join(__dirname, 'public', 'beds.html'));
});

app.get('/appointment-confirmation', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'appointment-confirmation.html'));
});

// Endpoint to create a Stripe Checkout session
app.post('/create-checkout-session', async (req, res) => {
    const { bedId } = req.body;

    try {
        const session = await stripe.checkout.sessions.create({
            payment_method_types: ['card'],
            line_items: [
                {
                    price_data: {
                        currency: 'usd',
                        product_data: {
                            name: `Booking ${bedId}`,
                        },
                        unit_amount: 2000, // Amount in cents ($20)
                    },
                    quantity: 1,
                },
            ],
            mode: 'payment',
            success_url: 'http://localhost:3000/success',
            cancel_url: 'http://localhost:3000/cancel',
        });

        res.json({ sessionId: session.id });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});
app.post('/create-bed-booking-session', async (req, res) => {
    const { userId, hospitalId, bedType, bookingDate, amount } = req.body;

    try {
        const session = await stripe.checkout.sessions.create({
            payment_method_types: ['card'],
            line_items: [
                {
                    price_data: {
                        currency: 'usd',
                        product_data: {
                            name: `Bed Booking at Hospital ${hospitalId}`,
                        },
                        unit_amount: amount * 100, // Convert to cents
                    },
                    quantity: 1,
                },
            ],
            mode: 'payment',
            success_url: 'http://localhost:3001/success?session_id={CHECKOUT_SESSION_ID}',
            cancel_url: 'http://localhost:3001/cancel',
        });

        // Insert booking record with 'Pending' payment status
        db.run(
            `INSERT INTO BedBooking (user_id, hospital_id, bed_type, booking_date, amount, payment_status)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [userId, hospitalId, bedType, bookingDate, amount, 'Pending'],
            function(err) {
                if (err) {
                    console.error('Error saving bed booking:', err);
                    return res.status(500).json({ error: 'Database error' });
                }
                res.json({ sessionId: session.id });
            }
        );
    } catch (error) {
        console.error('Error creating Stripe session:', error);
        res.status(500).json({ error: 'Stripe session creation failed' });
    }
});
app.get('/success', (req, res) => {
    const sessionId = req.query.session_id;

    stripe.checkout.sessions.retrieve(sessionId, (err, session) => {
        if (err) {
            console.error('Error retrieving session:', err);
            return res.status(500).send('Error confirming payment');
        }

        const userId = session.metadata.userId;

        // Update payment status to 'Completed'
        db.run(
            `UPDATE BedBooking SET payment_status = 'Completed' WHERE user_id = ? AND payment_status = 'Pending'`,
            [userId],
            (err) => {
                if (err) {
                    console.error('Error updating payment status:', err);
                }
            }
        );

        res.send('Payment successful and booking confirmed!');
    });
});


// API endpoint to get appointment details
app.get('/api/appointment/:id', (req, res) => {
    const appointmentId = req.params.id;
    
    const query = `
        SELECT 
            appointments.*,
            Doctor.name as doctor_name,
            Doctor.Qualification,
            HosDept.Department,
            Hospital.name as hospital_name,
            Hospital.address as hospital_address,
            Hospital.rating as hospital_rating
        FROM appointments
        JOIN Doctor ON appointments.dno = Doctor.Dno
        JOIN HosDept ON appointments.did = HosDept.id
        JOIN Hospital ON appointments.hid = Hospital.id
        WHERE appointments.opid = ?
    `;
    
    db.get(query, [appointmentId], (err, appointment) => {
        if (err) {
            console.error('Database error:', err);
            return res.status(500).json({ error: 'Database error' });
        }
        if (!appointment) {
            return res.status(404).json({ error: 'Appointment not found' });
        }
        res.json(appointment);
    });
});
// Doctor confirms appointment and send email
app.post('/api/confirm-appointment', (req, res) => {
    const { appointmentId } = req.body;

    // Update status in DB
    db.run(`UPDATE appointments SET status = 'Confirmed' WHERE id = ?`, [appointmentId], function(err) {
        if (err) {
            console.error('Error updating appointment:', err);
            return res.status(500).json({ success: false, message: 'Database error' });
        }

        // Get patient email to send notification
        db.get(`SELECT email, phno, app_date_time FROM appointments WHERE id = ?`, [appointmentId], (err, row) => {
            if (err || !row) {
                console.error('Error fetching appointment:', err);
                return res.status(500).json({ success: false, message: 'Appointment not found' });
            }

            const mailOptions = {
                from: 'your-email@gmail.com',
                to: row.email,
                subject: 'Appointment Confirmation',
                text: `Dear Patient,\n\nYour appointment has been confirmed. Please visit the hospital at your scheduled time: ${row.app_date_time}.\n\nThank you,\nHospital Management System`
            };

            transporter.sendMail(mailOptions, (error, info) => {
                if (error) {
                    console.error('Error sending email:', error);
                    return res.status(500).json({ success: false, message: 'Email failed to send' });
                }
                console.log('Email sent:', info.response);
                res.json({ success: true, message: 'Appointment confirmed and email sent!' });
            });
        });
    });
});


// Database initialization
db.serialize(() => {
    // Users table
    db.run(`
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT NOT NULL UNIQUE,
            email TEXT NOT NULL,
            phone TEXT NOT NULL,
            addhar TEXT NOT NULL,
            password TEXT NOT NULL
        );
    `);



    db.run(`DROP TABLE IF EXISTS Hospital`); // Hospital table
    db.run(`
        CREATE TABLE IF NOT EXISTS Hospital (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            rating REAL NOT NULL,
            address TEXT NOT NULL,
            tags TEXT NOT NULL,
            pno INTEGER NOT NULL
        );
    `);

    // Department table
    db.run(`
        CREATE TABLE IF NOT EXISTS HosDept (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            Department TEXT NOT NULL,
            Description TEXT,
            hospital_id INTEGER,
            FOREIGN KEY (hospital_id) REFERENCES Hospital(id)
        );
    `);

    // Doctor table with hospital linkage
    db.run(`
        CREATE TABLE IF NOT EXISTS Doctor (
            Dno INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            Phno TEXT NOT NULL,
            Address TEXT NOT NULL,
            DOB DATE NOT NULL,
            Gender TEXT CHECK(Gender IN ('Male', 'Female', 'Other')),
            Qualification TEXT NOT NULL,
            Workat INTEGER NOT NULL,  -- hospital id
            Workin INTEGER NOT NULL,  -- department id
            FOREIGN KEY (Workat) REFERENCES Hospital(id),
            FOREIGN KEY (Workin) REFERENCES HosDept(id)
        );
    `);

    // Appointments table
    db.run(`
        CREATE TABLE IF NOT EXISTS appointments (
            id INTEGER PRIMARY KEY,
            opid TEXT,
            pid TEXT,
            hid TEXT,
            did TEXT,
            dno TEXT,
            symptoms TEXT,
            app_date_time TEXT,
            phno TEXT NOT NULL,
            email TEXT NOT NULL
        );
    `);
    // Add status column if not exists
db.run(`ALTER TABLE appointments ADD COLUMN status TEXT DEFAULT 'Pending'`, (err) => {
  if (err && !err.message.includes('duplicate column')) {
    console.error('Error adding status column:', err.message);
  }
});


    // --- Sample Hospitals ---
    db.run(`DELETE FROM Hospital`);
    db.run(`
        INSERT INTO Hospital (id, name, rating, address, tags, pno)
        VALUES 
        (1, 'Apollo Hospital, Bengaluru', 4.8, 'Bannerghatta Main Rd, Bengaluru', 'Multispeciality, Emergency',9456879548),
        (2, 'Fortis Hospital, Mumbai', 4.7, 'Mulund West, Mumbai', 'Cardiology, Surgery',8954765489),
        (3, 'Manipal Hospital, Hyderabad', 4.6, 'Begumpet, Hyderabad', 'Neurology, Oncology',7564895486),
        (4, 'AIIMS, New Delhi', 4.9, 'Ansari Nagar, New Delhi', 'Government, Research',9564872596),
        (5, 'Ruby Hall Clinic, Pune', 4.5, 'Sassoon Road, Pune', 'Orthopedics, Pediatrics',4587962543);
    `);

    // --- Sample Departments ---
    db.run(`DELETE FROM HosDept`);
    db.run(`
        INSERT INTO HosDept (id, Department, Description, hospital_id)
        VALUES
        (1, 'Cardiology', 'Heart care and vascular treatment', 1),
        (2, 'Neurology', 'Brain and nervous system care', 2),
        (3, 'Pediatrics', 'Child healthcare and development', 3),
        (4, 'Orthopedics', 'Bone and joint care', 4),
        (5, 'Dermatology', 'Skin and cosmetic treatments', 5);
    `);

    // --- Sample Doctors (Indian Names) ---
    db.run(`DELETE FROM Doctor`);
    db.run(`
        INSERT INTO Doctor (name, Phno, Address, DOB, Gender, Qualification, Workat, Workin)
        VALUES
        ('Dr. Arjun Mehta', '9823011111', 'Bengaluru', '1980-06-14', 'Male', 'MD Cardiology', 1, 1),
        ('Dr. Priya Nair', '9876543210', 'Mumbai', '1985-02-28', 'Female', 'MD Neurology', 2, 2),
        ('Dr. Karthik Reddy', '9988776655', 'Hyderabad', '1978-09-05', 'Male', 'MD Pediatrics', 3, 3),
        ('Dr. Ananya Sharma', '9090909090', 'New Delhi', '1988-04-19', 'Female', 'MS Orthopedics', 4, 4),
        ('Dr. Neha Deshmukh', '9123456780', 'Pune', '1982-12-12', 'Female', 'MD Dermatology', 5, 5);
    `);

    console.log("✅ Hospitals, Departments, and Doctors linked successfully.");
});

app.listen(port, () => {
    console.log(`Server running at http://localhost:${port}`);
});
