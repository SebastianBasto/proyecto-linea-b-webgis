FROM python:3.11-slim

WORKDIR /app

RUN pip install --no-cache-dir flask flask-cors psycopg2-binary werkzeug gunicorn

COPY . .

EXPOSE 5000
CMD ["gunicorn", "--bind", "0.0.0.0:5000", "--workers", "2", "app:app"]