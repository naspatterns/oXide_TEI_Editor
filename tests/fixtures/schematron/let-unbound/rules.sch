<?xml version="1.0" encoding="UTF-8"?>
<schema xmlns="http://purl.oclc.org/dsdl/schematron">
  <pattern>
    <rule context="chapter">
      <assert test="@title = $expected">Title must be the expected one.</assert>
      <assert test="@n">A chapter needs @n.</assert>
    </rule>
  </pattern>
</schema>
