# Walkie Talkie development workspace

Expo React Native + TypeScript in mobile/; Django + PostgreSQL in backend/.
This is a development scaffold. OTP, messages, encryption, S3 and FCM are not implemented yet.

## Node
In WSL: source ~/.nvm/nvm.sh && nvm use

## PostgreSQL (once)
Start your PostgreSQL service yourself if needed. Create a local role and database:
  sudo -u postgres createuser --pwprompt walkie_user
  sudo -u postgres createdb --owner=walkie_user walkie_talkie
Edit backend/.env and set POSTGRES_PASSWORD to the password chosen above.

## Backend
  cd ~/projects/walkie-talkie/backend
  source .venv/bin/activate
  python manage.py migrate
  python manage.py runserver 127.0.0.1:8000

Health endpoint: http://127.0.0.1:8000/api/health/

## Mobile
  cd ~/projects/walkie-talkie
  source ~/.nvm/nvm.sh
  nvm use
  cd mobile
  npx expo start

Use Expo Go for the initial blank scaffold if your installed Expo Go supports its SDK. A development build and native iOS/Android work are needed for the intended Talkie features.

Keep secrets in WSL and out of Git. Add Twilio, FCM and S3 credentials only when their integrations are implemented; do not place secrets in the mobile app.

## Development OTP and chat

Django provides POST /api/auth/send-otp/ and /api/auth/verify-otp/ with JSON phone in E.164 format and a code for verification. Authenticated requests use Authorization: Token <token>. POST or GET /api/conversations/ and GET or POST /api/conversations/<id>/messages/ support direct text chat. Both participants must sign in first.

Configure the three Twilio variables in backend/.env. Never put Twilio credentials in Expo. Run migrations after PostgreSQL is working.

The mobile screen defaults to http://10.0.2.2:8000 (Android emulator). For a physical Android phone use a reachable development URL in mobile/.env as EXPO_PUBLIC_API_URL and configure DJANGO_ALLOWED_HOSTS to match. Restart Expo after changing the URL. The phone and Django need a suitable network connection. This initial local HTTP transport is for development only.

Text messages are currently stored in plaintext. End-to-end encryption, media/Talkies, contact sync, push notifications and persistent sessions are not implemented. Do not use real private conversations in this development prototype.

Backend tests, without PostgreSQL or actual SMS:
  cd ~/projects/walkie-talkie/backend
  .venv/bin/python manage.py test messaging --settings=config.test_settings

## Android prototype: Twilio and demo login

Enter a phone number and choose Proceed to receive a Twilio SMS, or Demo sign in and enter 1234. Demo sign in sends no SMS and works only when DJANGO_DEBUG=True AND ENABLE_DEMO_LOGIN=True. Anyone able to reach this development backend can use the demo code to sign in as any phone number. Disable the demo switch before exposing the backend beyond a controlled test environment. Test chat uses real backend data and is not end-to-end encrypted.

To test chat, sign in with two different phone numbers using the demo code. Each user can sync contacts to find the other once both have signed in.

Android phone: use Expo Go compatible with this project's SDK 56, or a matching development build. Start Expo yourself with npx expo start --go. The backend URL must be reachable by the phone. Set EXPO_PUBLIC_API_URL in mobile/.env and add the hostname to DJANGO_ALLOWED_HOSTS in backend/.env. The default Android-emulator address does not point to the WSL backend from a physical phone. Restart Expo and Django after updating environment values.

AWS S3 is configured in the backend. Run python manage.py check_s3 to perform a read-only bucket access check. The text-only prototype does not upload files yet.
