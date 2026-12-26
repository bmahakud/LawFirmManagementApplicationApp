from storages.backends.s3boto3 import S3Boto3Storage
from django.conf import settings


class StaticStorage(S3Boto3Storage):
    location = f'{settings.AWS_LOCATION}/static'
    default_acl = 'public-read'
    querystring_auth = False


class MediaStorage(S3Boto3Storage):
    location = f'{settings.AWS_LOCATION}/media'
    default_acl = 'private'
    file_overwrite = False
    querystring_auth = True
    querystring_expire = getattr(settings, 'AWS_QUERYSTRING_EXPIRE', 60)
    custom_domain = None
