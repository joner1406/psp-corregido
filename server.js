// Backend API para Sistema de Reportes de Computadores - server.js
const express = require('express');
const mysql = require('mysql2'); // Para MySQL
// const { Pool } = require('pg'); // Para PostgreSQL (descomentar si usas PostgreSQL)
const cors = require('cors');
const dotenv = require('dotenv');

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.static('public'));

// Configuración de base de datos MySQL
const db = mysql.createConnection({
    host: process.env.DB_HOST || 'localhost',
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'reportes_computadores'
});

// CONFIGURACIÓN ALTERNATIVA PARA POSTGRESQL (descomenta si usas PostgreSQL)
// const db = new Pool({
//     host: process.env.DB_HOST || 'localhost',
//     user: process.env.DB_USER || 'postgres',
//     password: process.env.DB_PASSWORD || '',
//     database: process.env.DB_NAME || 'reportes_computadores',
//     port: process.env.DB_PORT || 5432,
// });

// Conexión a la base de datos
db.connect((err) => {
    if (err) {
        console.error('Error conectando a la base de datos:', err);
        return;
    }
    console.log('Conectado a la base de datos MySQL');
});

// RUTAS DE LA API

// =================== REPORTES DE FALLOS ===================

// Obtener todos los reportes de fallos
app.get('/api/reportes', (req, res) => {
    const query = `
        SELECT 
            rf.id,
            rf.titulo,
            c.identificacion as computador,
            c.marca,
            c.modelo,
            ur.nombre as usuario_reporta,
            ta.nombre as tecnico_asignado,
            tf.nombre as tipo_fallo,
            rf.estado,
            rf.prioridad,
            rf.fecha_reporte,
            rf.fecha_solucion,
            a.nombre as ambiente
        FROM reportes_fallos rf
        JOIN computadores c ON rf.computador_id = c.id
        JOIN usuarios ur ON rf.usuario_reporta_id = ur.id
        LEFT JOIN usuarios ta ON rf.tecnico_asignado_id = ta.id
        LEFT JOIN tipos_fallo tf ON rf.tipo_fallo_id = tf.id
        LEFT JOIN ambientes a ON c.ambiente_id = a.id
        ORDER BY rf.fecha_reporte DESC
    `;
    
    db.query(query, (err, results) => {
        if (err) {
            console.error('Error al obtener reportes:', err);
            res.status(500).json({ error: 'Error al obtener reportes' });
            return;
        }
        res.json(results);
    });
});

// Obtener detalle completo de un reporte
app.get('/api/reportes/:id', (req, res) => {
    const reporteId = req.params.id;
    const query = `
        SELECT 
            rf.*,
            c.identificacion,
            c.marca,
            c.modelo,
            c.procesador,
            c.memoria_ram,
            c.sistema_operativo,
            ur.nombre as usuario_reporta,
            ur.email as email_usuario,
            ta.nombre as tecnico_asignado,
            ta.email as email_tecnico,
            tf.nombre as tipo_fallo,
            tf.categoria,
            a.nombre as ambiente_principal,
            GROUP_CONCAT(a2.nombre SEPARATOR ', ') as ambientes_afectados
        FROM reportes_fallos rf
        JOIN computadores c ON rf.computador_id = c.id
        JOIN usuarios ur ON rf.usuario_reporta_id = ur.id
        LEFT JOIN usuarios ta ON rf.tecnico_asignado_id = ta.id
        LEFT JOIN tipos_fallo tf ON rf.tipo_fallo_id = tf.id
        LEFT JOIN ambientes a ON c.ambiente_id = a.id
        LEFT JOIN reporte_ambientes ra ON rf.id = ra.reporte_id
        LEFT JOIN ambientes a2 ON ra.ambiente_id = a2.id
        WHERE rf.id = ?
        GROUP BY rf.id
    `;
    
    db.query(query, [reporteId], (err, results) => {
        if (err) {
            console.error('Error al obtener detalle del reporte:', err);
            res.status(500).json({ error: 'Error al obtener detalle del reporte' });
            return;
        }
        res.json(results[0] || {});
    });
});

// Crear nuevo reporte de fallo
app.post('/api/reportes', (req, res) => {
    const { 
        computador_id, 
        usuario_reporta_id, 
        tipo_fallo_id,
        titulo, 
        descripcion, 
        pasos_reproducir,
        prioridad,
        ambientes_afectados // Array de IDs de ambientes
    } = req.body;
    
    // Insertar reporte principal
    const reporteQuery = `
        INSERT INTO reportes_fallos (computador_id, usuario_reporta_id, tipo_fallo_id, titulo, descripcion, pasos_reproducir, prioridad) 
        VALUES (?, ?, ?, ?, ?, ?, ?)
    `;
    
    db.query(reporteQuery, [computador_id, usuario_reporta_id, tipo_fallo_id, titulo, descripcion, pasos_reproducir, prioridad], (err, result) => {
        if (err) {
            console.error('Error al crear reporte:', err);
            res.status(500).json({ error: 'Error al crear reporte' });
            return;
        }
        
        const reporteId = result.insertId;
        
        // Insertar ambientes afectados si existen
        if (ambientes_afectados && ambientes_afectados.length > 0) {
            const ambienteQuery = `INSERT INTO reporte_ambientes (reporte_id, ambiente_id) VALUES (?, ?)`;
            
            ambientes_afectados.forEach(ambienteId => {
                db.query(ambienteQuery, [reporteId, ambienteId], (err) => {
                    if (err) console.error('Error al insertar ambiente:', err);
                });
            });
        }
        
        // Registrar en seguimiento
        const seguimientoQuery = `
            INSERT INTO seguimiento_reportes (reporte_id, usuario_id, accion, comentario) 
            VALUES (?, ?, 'Reporte creado', 'Nuevo reporte de fallo registrado')
        `;
        db.query(seguimientoQuery, [reporteId, usuario_reporta_id]);
        
        res.json({ id: reporteId, message: 'Reporte creado exitosamente' });
    });
});

// Actualizar reporte (asignar técnico, cambiar estado, etc.)
app.put('/api/reportes/:id', (req, res) => {
    const reporteId = req.params.id;
    const { 
        tecnico_asignado_id, 
        estado, 
        solucion_aplicada, 
        tiempo_solucion,
        costo_reparacion,
        observaciones,
        usuario_id // Para el seguimiento
    } = req.body;
    
    let updateFields = [];
    let updateValues = [];
    
    if (tecnico_asignado_id !== undefined) {
        updateFields.push('tecnico_asignado_id = ?');
        updateValues.push(tecnico_asignado_id);
        if (tecnico_asignado_id && !estado) {
            updateFields.push('estado = ?', 'fecha_asignacion = NOW()');
            updateValues.push('asignado');
        }
    }
    
    if (estado !== undefined) {
        updateFields.push('estado = ?');
        updateValues.push(estado);
        
        if (estado === 'en_progreso') {
            updateFields.push('fecha_inicio_trabajo = NOW()');
        } else if (estado === 'resuelto') {
            updateFields.push('fecha_solucion = NOW()');
        }
    }
    
    if (solucion_aplicada !== undefined) {
        updateFields.push('solucion_aplicada = ?');
        updateValues.push(solucion_aplicada);
    }
    
    if (tiempo_solucion !== undefined) {
        updateFields.push('tiempo_solucion = ?');
        updateValues.push(tiempo_solucion);
    }
    
    if (costo_reparacion !== undefined) {
        updateFields.push('costo_reparacion = ?');
        updateValues.push(costo_reparacion);
    }
    
    if (observaciones !== undefined) {
        updateFields.push('observaciones = ?');
        updateValues.push(observaciones);
    }
    
    updateValues.push(reporteId);
    
    const query = `UPDATE reportes_fallos SET ${updateFields.join(', ')} WHERE id = ?`;
    
    db.query(query, updateValues, (err, result) => {
        if (err) {
            console.error('Error al actualizar reporte:', err);
            res.status(500).json({ error: 'Error al actualizar reporte' });
            return;
        }
        
        // Registrar en seguimiento
        if (usuario_id) {
            let accion = 'Reporte actualizado';
            if (estado === 'asignado') accion = 'Reporte asignado';
            else if (estado === 'en_progreso') accion = 'Inicio de trabajo';
            else if (estado === 'resuelto') accion = 'Reporte resuelto';
            
            const seguimientoQuery = `
                INSERT INTO seguimiento_reportes (reporte_id, usuario_id, accion, comentario) 
                VALUES (?, ?, ?, ?)
            `;
            db.query(seguimientoQuery, [reporteId, usuario_id, accion, solucion_aplicada || 'Reporte actualizado']);
        }
        
        res.json({ message: 'Reporte actualizado exitosamente' });
    });
});

// =================== REPORTES Y ESTADÍSTICAS ===================

// Dashboard - estadísticas generales
app.get('/api/dashboard', (req, res) => {
    const queries = {
        totalReportes: "SELECT COUNT(*) as total FROM reportes_fallos",
        reportesAbiertos: "SELECT COUNT(*) as abiertos FROM reportes_fallos WHERE estado IN ('abierto', 'asignado')",
        reportesResueltos: "SELECT COUNT(*) as resueltos FROM reportes_fallos WHERE estado = 'resuelto'",
        reportesHoy: "SELECT COUNT(*) as hoy FROM reportes_fallos WHERE DATE(fecha_reporte) = CURDATE()",
        computadoresActivos: "SELECT COUNT(*) as activos FROM computadores WHERE estado = 'activo'",
        tiempoPromedio: "SELECT AVG(tiempo_solucion) as promedio FROM reportes_fallos WHERE tiempo_solucion IS NOT NULL"
    };
    
    const stats = {};
    let completed = 0;
    
    Object.keys(queries).forEach(key => {
        db.query(queries[key], (err, results) => {
            if (!err) {
                stats[key] = results[0];
            }
            completed++;
            
            if (completed === Object.keys(queries).length) {
                res.json(stats);
            }
        });
    });
});

// Reportes por estado
app.get('/api/reportes/por-estado', (req, res) => {
    const query = `
        SELECT 
            estado,
            COUNT(*) as cantidad,
            AVG(CASE WHEN tiempo_solucion IS NOT NULL THEN tiempo_solucion END) as tiempo_promedio
        FROM reportes_fallos 
        GROUP BY estado
        ORDER BY cantidad DESC
    `;
    
    db.query(query, (err, results) => {
        if (err) {
            res.status(500).json({ error: 'Error al obtener reportes por estado' });
            return;
        }
        res.json(results);
    });
});

// Reportes por técnico
app.get('/api/reportes/por-tecnico', (req, res) => {
    const { mes, anio } = req.query;
    
    let query = `
        SELECT 
            u.nombre as tecnico,
            COUNT(rf.id) as total_reportes,
            SUM(CASE WHEN rf.estado = 'resuelto' THEN 1 ELSE 0 END) as reportes_resueltos,
            SUM(CASE WHEN rf.estado IN ('abierto', 'asignado', 'en_progreso') THEN 1 ELSE 0 END) as reportes_pendientes,
            AVG(rf.tiempo_solucion) as tiempo_promedio_solucion
        FROM usuarios u
        LEFT JOIN reportes_fallos rf ON u.id = rf.tecnico_asignado_id
        WHERE u.rol IN ('tecnico', 'admin')
    `;
    
    const params = [];
    
    if (mes && anio) {
        query += ` AND MONTH(rf.fecha_reporte) = ? AND YEAR(rf.fecha_reporte) = ?`;
        params.push(mes, anio);
    }
    
    query += ` GROUP BY u.id, u.nombre ORDER BY total_reportes DESC`;
    
    db.query(query, params, (err, results) => {
        if (err) {
            res.status(500).json({ error: 'Error al obtener reportes por técnico' });
            return;
        }
        res.json(results);
    });
});

// Tipos de fallo más comunes
app.get('/api/reportes/tipos-fallo', (req, res) => {
    const query = `
        SELECT 
            tf.nombre as tipo_fallo,
            tf.categoria,
            COUNT(rf.id) as cantidad,
            AVG(rf.tiempo_solucion) as tiempo_promedio,
            tf.prioridad
        FROM tipos_fallo tf
        LEFT JOIN reportes_fallos rf ON tf.id = rf.tipo_fallo_id
        GROUP BY tf.id, tf.nombre, tf.categoria, tf.prioridad
        HAVING cantidad > 0
        ORDER BY cantidad DESC
        LIMIT 10
    `;
    
    db.query(query, (err, results) => {
        if (err) {
            res.status(500).json({ error: 'Error al obtener tipos de fallo' });
            return;
        }
        res.json(results);
    });
});

// Reportes por ambiente
app.get('/api/reportes/por-ambiente', (req, res) => {
    const { fecha_inicio, fecha_fin } = req.query;
    
    let query = `
        SELECT 
            a.nombre as ambiente,
            COUNT(DISTINCT rf.id) as total_reportes,
            COUNT(DISTINCT c.id) as computadores_afectados
        FROM ambientes a
        LEFT JOIN computadores c ON a.id = c.ambiente_id
        LEFT JOIN reportes_fallos rf ON c.id = rf.computador_id
        LEFT JOIN reporte_ambientes ra ON (a.id = ra.ambiente_id AND ra.reporte_id = rf.id)
    `;
    
    const params = [];
    
    if (fecha_inicio && fecha_fin) {
        query += ` WHERE rf.fecha_reporte BETWEEN ? AND ?`;
        params.push(fecha_inicio, fecha_fin);
    }
    
    query += ` GROUP BY a.id, a.nombre ORDER BY total_reportes DESC`;
    
    db.query(query, params, (err, results) => {
        if (err) {
            res.status(500).json({ error: 'Error al obtener reportes por ambiente' });
            return;
        }
        res.json(results);
    });
});

// =================== DATOS MAESTROS ===================

// Obtener usuarios
app.get('/api/usuarios', (req, res) => {
    const { rol } = req.query;
    let query = 'SELECT id, nombre, email, rol, departamento FROM usuarios';
    const params = [];
    
    if (rol) {
        query += ' WHERE rol = ?';
        params.push(rol);
    }
    
    query += ' ORDER BY nombre';
    
    db.query(query, params, (err, results) => {
        if (err) {
            res.status(500).json({ error: 'Error al obtener usuarios' });
            return;
        }
        res.json(results);
    });
});

// Obtener computadores
app.get('/api/computadores', (req, res) => {
    const query = `
        SELECT 
            c.*,
            a.nombre as ambiente_nombre
        FROM computadores c
        LEFT JOIN ambientes a ON c.ambiente_id = a.id
        ORDER BY c.identificacion
    `;
    
    db.query(query, (err, results) => {
        if (err) {
            res.status(500).json({ error: 'Error al obtener computadores' });
            return;
        }
        res.json(results);
    });
});

// Obtener ambientes
app.get('/api/ambientes', (req, res) => {
    db.query('SELECT * FROM ambientes ORDER BY nombre', (err, results) => {
        if (err) {
            res.status(500).json({ error: 'Error al obtener ambientes' });
            return;
        }
        res.json(results);
    });
});

// Obtener tipos de fallo
app.get('/api/tipos-fallo', (req, res) => {
    db.query('SELECT * FROM tipos_fallo ORDER BY categoria, nombre', (err, results) => {
        if (err) {
            res.status(500).json({ error: 'Error al obtener tipos de fallo' });
            return;
        }
        res.json(results);
    });
});

// =================== SEGUIMIENTO ===================

// Obtener seguimiento de un reporte
app.get('/api/reportes/:id/seguimiento', (req, res) => {
    const reporteId = req.params.id;
    const query = `
        SELECT 
            sr.*,
            u.nombre as usuario_nombre
        FROM seguimiento_reportes sr
        JOIN usuarios u ON sr.usuario_id = u.id
        WHERE sr.reporte_id = ?
        ORDER BY sr.fecha_accion DESC
    `;
    
    db.query(query, [reporteId], (err, results) => {
        if (err) {
            res.status(500).json({ error: 'Error al obtener seguimiento' });
            return;
        }
        res.json(results);
    });
});

// Agregar comentario al seguimiento
app.post('/api/reportes/:id/seguimiento', (req, res) => {
    const reporteId = req.params.id;
    const { usuario_id, accion, comentario } = req.body;
    
    const query = `
        INSERT INTO seguimiento_reportes (reporte_id, usuario_id, accion, comentario) 
        VALUES (?, ?, ?, ?)
    `;
    
    db.query(query, [reporteId, usuario_id, accion, comentario], (err, result) => {
        if (err) {
            res.status(500).json({ error: 'Error al agregar seguimiento' });
            return;
        }
        res.json({ id: result.insertId, message: 'Seguimiento agregado exitosamente' });
    });
});

// Iniciar servidor
app.listen(PORT, () => {
    console.log(`🚀 Servidor corriendo en puerto ${PORT}`);
    console.log(`📊 Dashboard disponible en http://localhost:${PORT}`);
});

// Manejo de errores
process.on('unhandledRejection', (err) => {
    console.error('Error no manejado:', err);
});

process.on('SIGINT', () => {
    console.log('Cerrando conexión a la base de datos...');
    db.end();
    process.exit(0);
});

module.exports = app;