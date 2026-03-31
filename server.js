const express = require('express');
const cors = require('cors');
const axios = require('axios');
const crypto = require('crypto');

const app = express();
app.use(cors());
app.use(express.json());

// ============ КОНФИГУРАЦИЯ NOWPAYMENTS ============
const NOWPAYMENTS_API_KEY = 'P9MWQTW-Z2B48M4-MH38NC5-31EZVH7';
const IPN_SECRET = 'X4HMVF5GDJHvlCQTGqrJP6SWk3Wxyr+L';
const API_URL = 'https://api.nowpayments.io/v1';

// Хранилище заказов (в продакшене используй БД)
const orders = new Map();

// ============ СОЗДАНИЕ ПЛАТЕЖА ============
app.post('/api/create-payment', async (req, res) => {
    try {
        const { amount, orderId, email, tariff } = req.body;
        
        const paymentData = {
            price_amount: amount,
            price_currency: 'USD',
            pay_currency: 'USDT_TRC20',
            order_id: orderId,
            ipn_callback_url: 'https://copechat-ux.github.io/COPE/api/webhook/nowpayments',
            success_url: 'https://t.me/faith_service_bot',
            cancel_url: 'https://t.me/faith_service_bot'
        };
        
        const response = await axios.post(`${API_URL}/payment`, paymentData, {
            headers: {
                'x-api-key': NOWPAYMENTS_API_KEY,
                'Content-Type': 'application/json'
            }
        });
        
        if (response.data && response.data.payment_id) {
            orders.set(orderId, {
                paymentId: response.data.payment_id,
                status: 'waiting',
                amount: amount,
                email: email,
                tariff: tariff,
                createdAt: Date.now()
            });
            
            res.json({
                success: true,
                paymentId: response.data.payment_id,
                address: response.data.pay_address,
                amount: response.data.pay_amount,
                currency: response.data.pay_currency,
                orderId: orderId
            });
        } else {
            res.json({ success: false, error: 'Payment creation failed' });
        }
    } catch (error) {
        console.error('Create payment error:', error.response?.data || error.message);
        res.json({ success: false, error: error.response?.data?.message || 'Payment creation failed' });
    }
});

// ============ ВЕБХУК ДЛЯ УВЕДОМЛЕНИЙ ============
app.post('/api/webhook/nowpayments', (req, res) => {
    try {
        // Проверяем подпись (для безопасности)
        const signature = req.headers['x-nowpayments-sig'];
        const payload = JSON.stringify(req.body);
        const expectedSignature = crypto
            .createHmac('sha512', IPN_SECRET)
            .update(payload)
            .digest('hex');
        
        if (signature !== expectedSignature) {
            console.log('Invalid signature');
            return res.status(401).send('Invalid signature');
        }
        
        const { payment_id, order_id, payment_status, pay_amount, pay_currency } = req.body;
        
        if (payment_status === 'finished') {
            const order = orders.get(order_id);
            if (order && order.status !== 'paid') {
                order.status = 'paid';
                order.paymentStatus = payment_status;
                
                // Генерируем данные eSIM
                const phoneNumber = generateRandomPhone();
                const qrData = generateQRData();
                
                order.phoneNumber = phoneNumber;
                order.qrData = qrData;
                
                orders.set(order_id, order);
                
                // Отправляем email с eSIM (опционально)
                console.log(`✅ Payment confirmed for order ${order_id}`);
                console.log(`📱 Phone: ${phoneNumber}`);
                console.log(`🔗 QR: ${qrData}`);
            }
        }
        
        res.status(200).send('OK');
    } catch (error) {
        console.error('Webhook error:', error);
        res.status(500).send('Error');
    }
});

// ============ ПРОВЕРКА СТАТУСА ПЛАТЕЖА ============
app.post('/api/check-payment', async (req, res) => {
    try {
        const { orderId } = req.body;
        const order = orders.get(orderId);
        
        if (!order) {
            return res.json({ success: false, error: 'Order not found' });
        }
        
        if (order.status === 'paid') {
            return res.json({
                success: true,
                status: 'paid',
                qrData: order.qrData,
                phoneNumber: order.phoneNumber
            });
        }
        
        // Проверяем через API NOWPayments
        try {
            const response = await axios.get(`${API_URL}/payment/${order.paymentId}`, {
                headers: { 'x-api-key': NOWPAYMENTS_API_KEY }
            });
            
            const paymentStatus = response.data.payment_status;
            
            if (paymentStatus === 'finished') {
                order.status = 'paid';
                const phoneNumber = generateRandomPhone();
                const qrData = generateQRData();
                order.phoneNumber = phoneNumber;
                order.qrData = qrData;
                orders.set(orderId, order);
                
                return res.json({
                    success: true,
                    status: 'paid',
                    qrData: qrData,
                    phoneNumber: phoneNumber
                });
            } else if (paymentStatus === 'failed' || paymentStatus === 'expired') {
                order.status = 'expired';
                orders.set(orderId, order);
                return res.json({ success: true, status: 'expired' });
            } else {
                return res.json({ success: true, status: 'waiting' });
            }
        } catch (error) {
            return res.json({ success: true, status: 'waiting' });
        }
    } catch (error) {
        console.error('Check payment error:', error);
        res.json({ success: false, error: 'Check failed' });
    }
});

// ============ ВСПОМОГАТЕЛЬНЫЕ ФУНКЦИИ ============
function generateRandomPhone() {
    const prefix = '+7907';
    const num = Math.floor(1000000 + Math.random() * 9000000).toString();
    const formatted = num.replace(/(\d{3})(\d{2})(\d{2})/, '$1-$2-$3');
    return `${prefix} ${formatted}`;
}

function generateQRData() {
    const smdp = 'smdp.faithesim.com';
    const matchingId = 'FS' + Math.random().toString(36).substring(2, 12).toUpperCase();
    return `LPA:1$${smdp}$${matchingId}`;
}

// ============ ЗАПУСК СЕРВЕРА ============
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
});
