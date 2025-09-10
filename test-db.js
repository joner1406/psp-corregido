require('dotenv').config();
const mysql = require('mysql2'); // o const { Pool } = require('pg'); para PostgreSQL

// Para MySQL
const db = mysql.createConnection({
    host: process.env.DB_HOST,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME
});

db.connect((err) => {
    if (err) {
        console.error('❌ Error de conexión:', err.message);
        process.exit(1);
    }
    console.log('✅ Conexión exitosa a la base de datos!');
    
    db.query('SELECT COUNT(*) as total FROM usuarios', (err, results) => {
        if (err) {
            console.error('❌ Error en consulta:', err.message);
        } else {
            console.log('📊 Usuarios en BD:', results[0].total);
        }
        db.end();
    });
});