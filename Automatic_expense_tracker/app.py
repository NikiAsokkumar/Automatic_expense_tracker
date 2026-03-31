from flask import Flask, request, jsonify, render_template, redirect, url_for, session
import sqlite3, os, re, pickle
import numpy as np
from tensorflow.keras.models import load_model
from tensorflow.keras.preprocessing.sequence import pad_sequences
from werkzeug.security import generate_password_hash, check_password_hash
from datetime import datetime   # 🔒 DATE FIX – DO NOT REMOVE

# -------------------------------------------------
# PATH SETUP
# -------------------------------------------------
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.path.join(BASE_DIR, "expenses.db")
MODEL_DIR = os.path.join(BASE_DIR, "Models")

# -------------------------------------------------
# APP INIT
# -------------------------------------------------
app = Flask(
    __name__,
    template_folder=os.path.join(BASE_DIR, "templates"),
    static_folder=os.path.join(BASE_DIR, "static")
)
app.secret_key = "expense_tracker_secret_key"

# -------------------------------------------------
# LOAD ML MODEL
# -------------------------------------------------
model = load_model(os.path.join(MODEL_DIR, "expense_dl_model.h5"))

with open(os.path.join(MODEL_DIR, "tokenizer.pkl"), "rb") as f:
    tokenizer = pickle.load(f)

with open(os.path.join(MODEL_DIR, "label_encoder.pkl"), "rb") as f:
    label_encoder = pickle.load(f)

MAX_LEN = 10

# -------------------------------------------------
# HELPERS
# -------------------------------------------------
def get_db():
    return sqlite3.connect(DB_PATH)

def login_required():
    return "user_id" in session

def clean_text(text):
    text = text.lower()
    text = re.sub(r"[^a-z\s]", "", text)
    return re.sub(r"\s+", " ", text).strip()

def predict_category(desc):
    seq = tokenizer.texts_to_sequences([clean_text(desc)])
    padded = pad_sequences(seq, maxlen=MAX_LEN, padding="post")
    probs = model.predict(padded, verbose=0)
    idx = int(np.argmax(probs))
    return label_encoder.inverse_transform([idx])[0], float(np.max(probs))

# -------------------------------------------------
# 🔒 DATE FIX – FREEZE THIS LOGIC
# -------------------------------------------------
def fix_invalid_dates():
    db = get_db()
    db.execute("""
        UPDATE expenses
        SET created_at = datetime('now')
        WHERE created_at IS NULL
           OR created_at = 'null'
           OR TRIM(created_at) = ''
    """)
    db.commit()
    db.close()

# -------------------------------------------------
# LOGIN
# -------------------------------------------------
@app.route("/", methods=["GET", "POST"])
@app.route("/login", methods=["GET", "POST"])
def login():
    if request.method == "POST":
        db = get_db()
        cur = db.cursor()
        cur.execute(
            "SELECT id, password FROM users WHERE username=?",
            (request.form["username"],)
        )
        user = cur.fetchone()
        db.close()

        if user and check_password_hash(user[1], request.form["password"]):
            session["user_id"] = user[0]
            return redirect(url_for("predict_page"))

        return render_template("login.html", error="Invalid credentials")

    return render_template("login.html")

# -------------------------------------------------
# SIGNUP
# -------------------------------------------------
@app.route("/signup", methods=["GET", "POST"])
def signup():
    if request.method == "POST":
        try:
            db = get_db()
            db.execute(
                "INSERT INTO users (username, password) VALUES (?, ?)",
                (
                    request.form["username"],
                    generate_password_hash(request.form["password"])
                )
            )
            db.commit()
            db.close()
            return redirect(url_for("login"))
        except:
            return render_template("signup.html", error="Username exists")

    return render_template("signup.html")

# -------------------------------------------------
# LOGOUT
# -------------------------------------------------
@app.route("/logout")
def logout():
    session.clear()
    return redirect(url_for("login"))

# -------------------------------------------------
# PREDICT PAGE
# -------------------------------------------------
@app.route("/predict", methods=["GET", "POST"])
def predict_page():
    if not login_required():
        return redirect(url_for("login"))

    if request.method == "POST":
        category, conf = predict_category(request.form["description"])

        db = get_db()
        db.execute("""
            INSERT INTO expenses
            (user_id, description, amount, category, confidence, created_at)
            VALUES (?, ?, ?, ?, ?, datetime('now'))
        """, (
            session["user_id"],
            request.form["description"],
            float(request.form["amount"]),
            category,
            conf
        ))
        db.commit()
        db.close()

        return render_template(
            "index.html",
            category=category,
            confidence=round(conf, 2),
            show_dashboard=True
        )

    return render_template("index.html")

# -------------------------------------------------
# DASHBOARD
# -------------------------------------------------
@app.route("/dashboard")
def dashboard():
    if not login_required():
        return redirect(url_for("login"))

    db = get_db()
    cur = db.cursor()
    cur.execute(
        "SELECT username FROM users WHERE id=?",
        (session["user_id"],)
    )
    user = cur.fetchone()
    db.close()

    username = user[0] if user else "User"

    return render_template("dashboard.html", username=username)
# -------------------------------------------------
# ANALYTICS – YEARS
# -------------------------------------------------
@app.route("/analytics/years")
def analytics_years():
    db = get_db()
    cur = db.cursor()
    cur.execute("""
        SELECT DISTINCT strftime('%Y', created_at)
        FROM expenses
        WHERE user_id=?
        ORDER BY 1 DESC
    """, (session["user_id"],))
    years = [r[0] for r in cur.fetchall()]
    db.close()
    return jsonify(years)

# -------------------------------------------------
# ✅ ANALYTICS – BAR (TOTAL ONLY – FIXED)
# -------------------------------------------------
@app.route("/analytics/bar")
def analytics_bar():
    y = request.args.get("year")
    m = request.args.get("month")

    db = get_db()
    cur = db.cursor()

    # 🔥 IMPORTANT FIX: COALESCE prevents NULL
    cur.execute("""
        SELECT COALESCE(SUM(amount), 0)
        FROM expenses
        WHERE user_id=?
          AND substr(created_at,1,4)=?
          AND substr(created_at,6,2)=?
    """, (session["user_id"], y, m))

    total = cur.fetchone()[0]
    db.close()

    return jsonify([
        {
            "label": "Total Expense",
            "total": total
        }
    ])

# -------------------------------------------------
# ANALYTICS – PIE
# -------------------------------------------------
@app.route("/analytics/pie")
def analytics_pie():
    y = request.args.get("year")
    m = request.args.get("month")

    db = get_db()
    cur = db.cursor()
    cur.execute("""
        SELECT category, SUM(amount)
        FROM expenses
        WHERE user_id=?
          AND strftime('%Y', created_at)=?
          AND strftime('%m', created_at)=?
        GROUP BY category
    """, (session["user_id"], y, m))

    rows = cur.fetchall()
    db.close()

    return jsonify([
        {"category": r[0], "total": r[1]}
        for r in rows
    ])

# -------------------------------------------------
# TABLE API (DATE SAFE)
# -------------------------------------------------
@app.route("/api/expenses")
def api_expenses():
    if not login_required():
        return jsonify([])

    y = request.args["year"]
    m = request.args["month"]
    view = request.args.get("view")      # optional
    week = request.args.get("week")      # optional

    db = get_db()
    cur = db.cursor()
    base_query = """
        SELECT id, created_at, description, amount, category
        FROM expenses
        WHERE user_id=?
        AND strftime('%Y', created_at)=?
        AND strftime('%m', created_at)=?
    """

    params = [session["user_id"], y, m]

    # 🔹 WEEKLY FILTER (OPTIONAL)
    if view == "weekly" and week:
        week = int(week)

        # SQLite week number (Monday based)
        base_query += " AND strftime('%W', created_at)=?"
        params.append(f"{week:02d}")

    base_query += " ORDER BY created_at DESC"

    cur.execute(base_query, params)


    rows = cur.fetchall()
    db.close()

    result = []
    for r in rows:
        try:
            dt = datetime.strptime(r[1], "%Y-%m-%d %H:%M:%S")
            formatted_date = dt.strftime("%d %b %Y")
        except:
            formatted_date = "N/A"

        result.append({
            "id": r[0],
            "date": formatted_date,
            "raw_date": r[1][:10],
            "description": r[2],
            "amount": f"Rs. {int(r[3])}",
            "category": r[4]
        })

    return jsonify(result)

# -------------------------------------------------
# ADD / EDIT / DELETE
# -------------------------------------------------
@app.route("/api/expense/add_auto", methods=["POST"])
def add_expense_auto():
    if not login_required():
        return jsonify({"status": "unauthorized"}), 401

    data = request.json
    desc = data["description"]
    amt = float(data["amount"])
    date = data.get("date")   # 👈 NEW

    category, conf = predict_category(desc)

    db = get_db()
    db.execute("""
        INSERT INTO expenses
        (user_id, description, amount, category, confidence, created_at)
        VALUES (?, ?, ?, ?, ?, ?)
    """, (
        session["user_id"],
        desc,
        amt,
        category,
        conf,
        date + " 00:00:00"   # 👈 DATE STORED
    ))
    db.commit()
    db.close()

    return jsonify({"status": "success", "category": category})

@app.route("/api/expense/edit", methods=["POST"])
def edit_expense():
    data = request.json

    db = get_db()
    db.execute("""
        UPDATE expenses
        SET description=?, amount=?, created_at=?
        WHERE id=? AND user_id=?
    """, (
        data["description"],
        float(data["amount"]),
        data["date"] + " 00:00:00",   # 👈 DATE UPDATE
        data["id"],
        session["user_id"]
    ))
    db.commit()
    db.close()

    return jsonify({"status": "success"})

@app.route("/api/expense/delete", methods=["POST"])
def delete_expense():
    data = request.json

    db = get_db()
    db.execute(
        "DELETE FROM expenses WHERE id=? AND user_id=?",
        (data["id"], session["user_id"])
    )
    db.commit()
    db.close()

    return jsonify({"status": "success"})

# -------------------------------------------------
if __name__ == "__main__":
    fix_invalid_dates()   # 🔒 DO NOT REMOVE
    app.run(debug=True)
#--------------------------------------------------