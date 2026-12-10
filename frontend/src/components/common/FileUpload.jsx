import "./FileUpload.css";

export default function FileUpload({
  id,
  label = "Upload photo",
  accept,
  onChange,
  statusText = "No file chosen",
  helper,
  required = false,
  multiple = false,
  inputRef,
  className = "",
}) {
  return (
    <div className={`file-upload ${className}`.trim()}>
      <input
        id={id}
        ref={inputRef}
        className="file-upload-input"
        type="file"
        accept={accept}
        onChange={onChange}
        required={required}
        multiple={multiple}
      />
      <div className="file-upload-control">
        <label className="btn btn-sand btn-sm file-upload-trigger" htmlFor={id}>
          {label}
        </label>
        <span className="file-upload-status" role="status">{statusText}</span>
      </div>
      {helper && <small className="file-upload-helper">{helper}</small>}
    </div>
  );
}
