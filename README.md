# dashboard

## Database configuration

Copy `.env.example` to `.env` and replace the database placeholders with the
credentials and database name for your existing MySQL database. The application
requires `DBHOST`, `DBUSER`, `DBPASSWD`, and `DBDATABASE` to connect. `.env` is
git-ignored and should not be committed.

Start the application with `npm start` after configuring `.env`.