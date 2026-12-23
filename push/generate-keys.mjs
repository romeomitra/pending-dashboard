import webpush from 'web-push';
const keys=webpush.generateVAPIDKeys();
console.log('VAPID_PUBLIC_KEY='+keys.publicKey);
console.log('VAPID_PRIVATE_KEY='+keys.privateKey);
console.log('Keep the private key in a protected secret store. Do NOT commit it.');
