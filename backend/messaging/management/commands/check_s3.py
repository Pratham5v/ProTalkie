from botocore.exceptions import BotoCoreError, ClientError
from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from messaging.s3 import get_s3_client

class Command(BaseCommand):
    help = "Check read-only access to the configured S3 bucket."

    def handle(self, *args, **options):
        try:
            client = get_s3_client()
            result = client.head_bucket(Bucket=settings.AWS_S3_BUCKET)
        except ValueError as exc:
            raise CommandError(str(exc))
        except ClientError as exc:
            code = exc.response.get("Error", {}).get("Code", "unknown")
            raise CommandError("S3 bucket access failed (AWS error " + str(code) + "). Verify bucket, region, credentials and IAM permissions.")
        except BotoCoreError:
            raise CommandError("Could not connect to S3. Check credentials, region and network access.")
        region = result.get("ResponseMetadata", {}).get("HTTPHeaders", {}).get("x-amz-bucket-region")
        if region and region != settings.AWS_REGION:
            self.stdout.write(self.style.WARNING("Bucket is reachable but the configured region differs from the bucket region."))
        self.stdout.write(self.style.SUCCESS("S3 bucket access confirmed (HeadBucket)."))
