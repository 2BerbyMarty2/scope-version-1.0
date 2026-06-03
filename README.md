# S.C.O.P.E. - Smart Custom Object Project Environment

S.C.O.P.E. is a lightweight, local, database-free web-based application designed to streamline the image annotation and object detection dataset preparation process. It offers a local workspace to import datasets, annotate objects manually, utilize pre-trained YOLO machine learning models for automated bounding box detection, and export data in YOLO-compliant formats.

## Key Features

* Local Data Management: Operates entirely without an external database, utilizing the local filesystem and structured JSON files to store configuration data and annotation coordinates.
* Interactive Web Annotator: A browser-based interface where users can manually draw bounding boxes, assign classes, and modify coordinates on loaded images.
* YOLO-Powered Automated Detection: Integrates pre-trained Ultralytics YOLO models (such as YOLOv11 nano) to run local, automated inference on images, pre-populating suggested annotations to accelerate dataset building.
* Flexible Dataset Exporting: Packages manual and automated annotations into the standardized YOLO text format accompanied by a properly mapped data configuration file.
* Dynamic Class Configuration: Allows users to update project detection labels dynamically from the application settings panel.

## Architecture and File Structure

S.C.O.P.E. is built using Python on the Flask web framework, utilizing native HTML/CSS/JavaScript templates for the frontend interface.

The application directory structure is organized as follows:
* app.py: The main Flask server application handling all web routing and API endpoints.
* models/: Directory housing local pre-trained AI models used for background inference tasks.
* services/: Modular Python backend handlers split by utility:
  * annotation_engine.py: Logic governing manual bounding box manipulation and storage coordinates.
  * image_loader.py: Core filesystem utilities to scan and map local image paths.
  * json_settings.py: Standard read/write services for settings.json.
  * yolo_inference.py: Wrapper processing automated bounding box predictions through Ultralytics YOLO.
  * yolo_export.py: Compiles filesystem data into text files optimized for training sets.
* templates/: Directory holding front-end layout configurations (base, dashboard, annotator, settings).
* data/: Holds local system configuration profiles, including settings.json.

## Prerequisites

Ensure you have the following installed on your machine before deployment:
* Python 3.10 or higher
* pip (Python package installer)

## Installation and Setup

Follow these steps to configure your local development environment:

1. Clone or download the repository to your machine.
2. Open your terminal or command prompt and navigate to the project root folder.
3. Install the required dependencies using requirements.txt:
   pip install -r requirements.txt

## Running the Application

To start the local deployment web server, run the primary execution script from the root directory:

python app.py

Once executed, open your preferred web browser and navigate to the local hosting port:

http://127.0.0.1:5000/

From the home dashboard, you will be able to configure your asset directory path and start the object recognition workflow.