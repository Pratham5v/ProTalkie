from functools import lru_cache
import boto3
from django.conf import settings

@lru_cache(maxsize=1)
def get_s3_client():
    if not settings.AWS_REGION or not settings.AWS_S3_BUCKET:
        raise ValueError("AWS_REGION and AWS_S3_BUCKET must be set in backend/.env")
    return boto3.client("s3", region_name=settings.AWS_REGION)
