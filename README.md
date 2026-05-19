# S.C.O.P.E. (Smart Computer Object Processing Engine)

S.C.O.P.E. is a lightweight, local, Django-based prototype web application designed for image annotation to easily generate YOLO datasets. 

It provides an intuitive, high-performance HTML5 Canvas interface for drawing bounding boxes and managing classes visually. It is entirely database-free, utilizing a local JSON configuration system to store settings.

---

## 🚀 Features

- **Local Image Loading**: Instantly load images from any absolute local directory path defined in Settings.
- **HTML5 Canvas Drawing**: Draw and drag bounding boxes directly on top of your images.
- **YOLO Labeling Standard**: Saves annotations in real-time as normalized coordinates (`class_id x_center y_center width height`) inside `.txt` files right next to your images.
- **1-Click YOLO Export**: Automatically copies annotated images/labels into a clean structure and generates the required `data.yaml` configuration file for model training.
- **No Database Setup Required**: Runs entirely locally via `settings.json` configuration.
- **Sleek Premium Aesthetic**: Modern dark-mode theme tailored for prolonged annotation sessions to reduce eye strain.

---

## 🛠️ Tech Stack

- **Backend**: Python 3, Django 6.0+
- **Frontend**: Vanilla HTML5, CSS, and JavaScript (Canvas API)
- **Serialization**: JSON (for project settings), YAML (for YOLO export)

---

## 📁 Project Structure

```text
scope/
│
├── annotator/                   # Main Django App
│   ├── data/
│   │   └── settings.json        # Dynamic project configuration
│   ├── services/
│   │   ├── json_settings.py     # Settings I/O service
│   │   ├── image_loader.py      # Folder scanner and image fetcher
│   │   ├── annotation_engine.py # YOLO annotation standard exporter
│   │   └── yolo_export.py       # YOLO dataset packager & data.yaml writer
│   ├── templates/annotator/
│   │   ├── base.html            # Layout & Premium Dark styling
│   │   ├── dashboard.html       # Overview and 1-click dataset exporter
│   │   ├── settings.html        # Local directories & class config
│   │   └── annotator.html       # Core drawing tool (Canvas UI)
│   ├── urls.py                  # API endpoints and page routing
│   └── views.py                 # UI controllers & JSON backend
│
├── scope_project/               # Django settings & routing
├── manage.py                    # Django CLI
├── .gitignore                   # Safe Git ignore configuration
└── README.md                    # Project overview (this file)
```

---

## ⚙️ Installation & Running

Follow these steps to run S.C.O.P.E. locally:

### 1. Clone the repository & Navigate
```bash
git clone https://github.com/2BerbyMarty2/scope_version_1.0.git
cd scope_version_1.0
```

### 2. Set up a Virtual Environment
```bash
python3 -m venv .venv
source .venv/bin/activate
```

### 3. Install Dependencies
```bash
pip install django pyyaml
```

### 4. Apply Default Migrations
*(Required for Django's core application layers to run without warnings)*
```bash
python manage.py migrate
```

### 5. Start the Server
```bash
python manage.py runserver
```

Now, navigate to **[http://127.0.0.1:8000/](http://127.0.0.1:8000/)** in your web browser.

---

## 🎯 How to Use

1. Go to **Settings**.
2. Input the **Absolute Path** of the local folder containing your raw images (e.g. `/Users/username/Desktop/images`).
3. Set your class labels as a comma-separated list (e.g., `car, person, bicycle`) and save.
4. Go to **Annotator** and draw your bounding boxes on the current image. Select the corresponding class from the left panel.
5. Click **Save Annotations** (this generates `.txt` files directly alongside your images).
6. Use **Next** and **Previous** to navigate.
7. Return to the **Dashboard** and click **Export to YOLO Format** to package your ready dataset under an `/export` subdirectory with `data.yaml`.
