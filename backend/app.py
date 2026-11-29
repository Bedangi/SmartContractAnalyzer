import logging

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware

from routes.summarizer import router as summarizer_router
from routes.risk import router as risk_router
from routes.classification import router as classification_router
from routes.segmentation import router as segmentation_router

from database import (
    get_domain_recommendations_for_site,
    get_saved_analysis_for_site,
    save_analysis_document,
)

logger = logging.getLogger(__name__)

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
    

@app.get("/api/analysis/site")
def get_site_analysis(source_url: str):
    try:
        saved_analysis = get_saved_analysis_for_site(source_url)
        return {
            "found": saved_analysis is not None,
            **(saved_analysis or {}),
        }

    except ValueError as e:
        raise HTTPException(
            status_code=400,
            detail=str(e)
        ) from e

    except Exception:
        logger.exception("Failed to look up saved site analysis")
        raise HTTPException(
            status_code=500,
            detail="Failed to look up saved analysis."
        ) from None


@app.get("/api/analysis/recommendations")
def get_site_recommendations(source_url: str):
    try:
        return get_domain_recommendations_for_site(source_url)

    except ValueError as e:
        raise HTTPException(
            status_code=400,
            detail=str(e)
        ) from e

    except Exception:
        logger.exception("Failed to load same-domain recommendations")
        raise HTTPException(
            status_code=500,
            detail="Failed to load recommendations."
        ) from None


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
