from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from routes.summarizer import router as summarizer_router
from routes.risk import router as risk_router
from routes.classification import router as classification_router
from routes.segmentation import router as segmentation_router

from database import save_analysis_document
from fastapi import HTTPException

app = FastAPI(
    title="Smart Contract Analyzer API",
    version="1.0.0",
)


# --------------------------------------------------
# CORS
# --------------------------------------------------

app.add_middleware(
    CORSMiddleware,

    allow_origins=[
        "http://localhost:3000",
    ],

    allow_credentials=True,

    allow_methods=["*"],

    allow_headers=["*"],
)


# --------------------------------------------------
# Routes
# --------------------------------------------------

app.include_router(
    summarizer_router
)

app.include_router(
    risk_router
)

app.include_router(classification_router)
app.include_router(segmentation_router)

# --------------------------------------------------
# Health Check
# --------------------------------------------------

@app.get("/health")
def health_check():

    return {
        "status": "ok"
    }
    


@app.post("/api/analysis/save")
async def save_analysis(payload: dict):

    try:
        # All three analysis results are mandatory.
        summary_data = payload["summary_data"]
        risk_data = payload["risk_data"]
        classification_data = payload["classification_data"]
        source_document = payload["source_document"]

        result = save_analysis_document(
            source_document=source_document,
            summary_data=summary_data,
            risk_data=risk_data,
            classification_data=classification_data
        )

        return result

    except KeyError as e:
        raise HTTPException(
            status_code=400,
            detail=f"Missing required data: {str(e)}"
        )

    except ValueError as e:
        raise HTTPException(
            status_code=400,
            detail=str(e)
        )

    except Exception as e:
        print(f"MongoDB save error: {e}")

        raise HTTPException(
            status_code=500,
            detail="Failed to save analysis."
        )
