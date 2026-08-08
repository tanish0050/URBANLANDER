# Deploy URBANLANDER on Streamlit

Streamlit Community Cloud cannot run `server.js`. Keep the Node service on Render:
it handles the enquiry API, database, admin login, OTP, and Gmail notifications.
`streamlit_app.py` is the Streamlit frontend and sends enquiries to that API.

## 1. Upload the project to GitHub

Create a GitHub repository and upload this project. Do not upload `.env` or
`enquiries.db`.

## 2. Deploy the Node API on Render

Create a Render Web Service from the repository with these commands:

```text
Build Command: npm install
Start Command: npm start
```

In Render Environment, add your existing variables:

```text
ADMIN_EMAIL=your-email@gmail.com
ADMIN_PASSWORD=your-admin-password
SMTP_USER=your-email@gmail.com
SMTP_PASS=your-16-character-google-app-password
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
NOTIFICATION_EMAIL=your-email@gmail.com
DATABASE_URL=your-render-postgres-url
NODE_ENV=production
```

After deployment, copy the Render URL, for example
`https://urbanlander.onrender.com`.

## 3. Deploy the Streamlit frontend

1. Open [share.streamlit.io](https://share.streamlit.io) and sign in with GitHub.
2. Choose **Create app** and select this repository and branch.
3. Set **Main file path** to `streamlit_app.py`.
4. Open **Advanced settings → Secrets** and paste:

   ```toml
   API_BASE_URL = "https://urbanlander.onrender.com"
   ```

   Replace the URL with your actual Render URL.
5. Click **Deploy**.

The Streamlit form now saves each enquiry through the Render API and sends the
Gmail notification configured in Render.

## Local test

First run the API in one terminal:

```powershell
npm start
```

Then in a second terminal:

```powershell
$env:API_BASE_URL="http://localhost:3000"
python -m pip install -r requirements.txt
streamlit run streamlit_app.py
```
